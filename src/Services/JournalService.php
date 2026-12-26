<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Clock;
use Everlog\Core\Database;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use PDO;

class JournalService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    public function getDailyPage(int $userId, string $date): array
    {
        if (!Validator::isValidDate($date)) {
            Response::error('Invalid date.', 422);
        }

        $taskService = new TaskService();
        $tasks = $taskService->getDailyOccurrences($userId, $date);

        $stmt = $this->db->prepare(
            'SELECT id, entry_type, scope, entry_date, end_date, entry_time, repeat_rule, entry_month, title, content, is_significant, cancelled_at, created_at
             FROM journal_entries
             WHERE user_id = :uid AND deleted_at IS NULL
               AND (entry_date = :edate1 OR (entry_date < :edate2 AND end_date IS NOT NULL AND end_date >= :edate3))
             ORDER BY entry_type ASC, entry_time IS NULL, entry_time ASC, entry_date ASC, id ASC'
        );
        $stmt->execute([':uid' => $userId, ':edate1' => $date, ':edate2' => $date, ':edate3' => $date]);
        $repeats = new RepeatService();
        $entries = array_merge($repeats->decorate($userId, $stmt->fetchAll()), $repeats->occurrencesBetween($userId, $date, $date));
        usort($entries, static fn($a, $b) => [$a['entry_type'], $a['entry_time'] ?? '99', (int)$a['id']] <=> [$b['entry_type'], $b['entry_time'] ?? '99', (int)$b['id']]);

        $month = substr($date, 0, 7);
        $monthlyOpenTasks = $taskService->getMonthlyTasks($userId, $month);
        $unscheduledMonthly = array_values(array_filter(
            $monthlyOpenTasks,
            fn(array $t) => $t['occurrence_status'] === 'open' && $t['scheduled_date'] === null
        ));

        return [
            'date'                => $date,
            'tasks'               => $tasks,
            'entries'             => $entries,
            'mood'                => $this->getMood($userId, $date),
            'unscheduled_monthly' => $unscheduledMonthly,
        ];
    }

    public function getMonthlyPage(int $userId, string $month): array
    {
        if (!Validator::isValidMonth($month)) {
            Response::error('Invalid month.', 422);
        }

        $taskService = new TaskService();
        $monthlyTasks = $taskService->getMonthlyTasks($userId, $month);

        // Events & significant notes for this month (from daily, monthly, and future_log!)
        $eStmt = $this->db->prepare(
            'SELECT id, entry_type, scope, entry_date, end_date, entry_time, repeat_rule, entry_month, title, content, is_significant, cancelled_at, created_at
             FROM journal_entries
             WHERE user_id = :uid AND deleted_at IS NULL
               AND (scope IN ("monthly", "future_log") OR is_significant = 1)
               AND (
                    (entry_date IS NULL AND entry_month = :emonth)
                 OR (entry_date IS NOT NULL AND entry_date <= :mend AND COALESCE(end_date, entry_date) >= :mstart)
               )
             ORDER BY COALESCE(entry_date, CONCAT(entry_month, "-01")) ASC, id ASC'
        );
        $monthStart = $month . '-01';
        $monthEnd = date('Y-m-t', strtotime($monthStart));
        $eStmt->execute([':uid' => $userId, ':emonth' => $month, ':mend' => $monthEnd, ':mstart' => $monthStart]);
        $repeats = new RepeatService();
        $events = array_merge($repeats->decorate($userId, $eStmt->fetchAll()), $repeats->occurrencesBetween($userId, $monthStart, $monthEnd));

        // Which event the user chose to show on days that have several
        $hStmt = $this->db->prepare(
            'SELECT day, entry_id FROM day_headlines WHERE user_id = :uid AND day BETWEEN :ms AND :me'
        );
        $hStmt->execute([':uid' => $userId, ':ms' => $monthStart, ':me' => $monthEnd]);
        $headlines = [];
        foreach ($hStmt->fetchAll() as $h) {
            $headlines[$h['day']] = (int)$h['entry_id'];
        }

        // Days that have any daily journal activity (tasks or entries)
        $actStmt = $this->db->prepare(
            'SELECT DISTINCT occurrence_date AS d FROM task_occurrences
             WHERE user_id = :uid1 AND occurrence_month = :m1 AND occurrence_date IS NOT NULL
             UNION
             SELECT DISTINCT entry_date AS d FROM journal_entries
             WHERE user_id = :uid2 AND entry_month = :m2 AND entry_date IS NOT NULL AND deleted_at IS NULL'
        );
        $actStmt->execute([':uid1' => $userId, ':m1' => $month, ':uid2' => $userId, ':m2' => $month]);
        $activeDates = array_column($actStmt->fetchAll(), 'd');

        // Monthly goals
        $monthlyGoals = (new GoalService())->goalsForMonth($userId, $month);

        // Monthly reflection
        $rStmt = $this->db->prepare(
            'SELECT went_well, didnt_go_well, accomplished, learned, next_focus, updated_at
             FROM monthly_reflections WHERE user_id = :uid AND month_key = :m LIMIT 1'
        );
        $rStmt->execute([':uid' => $userId, ':m' => $month]);
        $reflection = $rStmt->fetch() ?: null;

        return [
            'month'        => $month,
            'tasks'        => $monthlyTasks,
            'events'       => $events,
            'headlines'    => (object)$headlines,
            'active_dates' => $activeDates,
            'goals'        => $monthlyGoals,
            'reflection'   => $reflection,
        ];
    }

    /** Dated events / significant notes across a whole year, plus the user's chosen day headlines. */
    public function getYearHighlights(int $userId, int $year): array
    {
        if ($year < 1970 || $year > 2200) {
            Response::error('Invalid year.', 422);
        }
        $ys = sprintf('%04d-01-01', $year);
        $ye = sprintf('%04d-12-31', $year);

        $eStmt = $this->db->prepare(
            'SELECT id, entry_type, scope, entry_date, end_date, entry_time, repeat_rule, title, cancelled_at
             FROM journal_entries
             WHERE user_id = :uid AND deleted_at IS NULL
               AND (scope IN ("monthly", "future_log") OR is_significant = 1)
               AND entry_date IS NOT NULL
               AND entry_date <= :ye AND COALESCE(end_date, entry_date) >= :ys
             ORDER BY entry_date ASC, id ASC'
        );
        $eStmt->execute([':uid' => $userId, ':ye' => $ye, ':ys' => $ys]);
        $repeats = new RepeatService();
        $events = array_merge($repeats->decorate($userId, $eStmt->fetchAll()), $repeats->occurrencesBetween($userId, $ys, $ye));

        $mStmt = $this->db->prepare('SELECT day, mood, note FROM day_moods WHERE user_id = :uid AND day BETWEEN :ys AND :ye');
        $mStmt->execute([':uid' => $userId, ':ys' => $ys, ':ye' => $ye]);
        $moods = [];
        foreach ($mStmt->fetchAll() as $m) {
            $moods[$m['day']] = ['mood' => (int)$m['mood'], 'note' => $m['note']];
        }

        $hStmt = $this->db->prepare(
            'SELECT day, entry_id FROM day_headlines WHERE user_id = :uid AND day BETWEEN :ys AND :ye'
        );
        $hStmt->execute([':uid' => $userId, ':ys' => $ys, ':ye' => $ye]);
        $headlines = [];
        foreach ($hStmt->fetchAll() as $h) {
            $headlines[$h['day']] = (int)$h['entry_id'];
        }

        return [
            'year'      => $year,
            'events'    => $events,
            'headlines' => (object)$headlines,
            'moods'     => (object)$moods,
        ];
    }

    public function getFutureLog(int $userId, int $year): array
    {
        $stmt = $this->db->prepare(
            'SELECT id, entry_type, scope, entry_date, end_date, entry_time, repeat_rule, entry_month, title, content, is_significant, cancelled_at, created_at
             FROM journal_entries
             WHERE user_id = :uid AND scope = "future_log" AND deleted_at IS NULL
               AND (
                    (entry_date IS NULL AND LEFT(entry_month, 4) = :yr)
                 OR (entry_date IS NOT NULL AND entry_date <= :yend AND COALESCE(end_date, entry_date) >= :ystart)
               )
             ORDER BY COALESCE(entry_date, CONCAT(entry_month, "-01")) ASC, id ASC'
        );
        $stmt->execute([
            ':uid' => $userId,
            ':yr' => (string)$year,
            ':yend' => sprintf('%04d-12-31', $year),
            ':ystart' => sprintf('%04d-01-01', $year),
        ]);
        return (new RepeatService())->decorate($userId, $stmt->fetchAll());
    }

    public function createEntry(int $userId, array $input): array
    {
        $title = Validator::str($input['title'] ?? '', 500);
        if ($title === '') {
            Response::error('Entry text is required.', 422);
        }

        $entryType = Validator::isValidEnum($input['entry_type'] ?? '', ['event', 'note']) ? $input['entry_type'] : 'note';
        $scope = Validator::isValidEnum($input['scope'] ?? '', ['daily', 'monthly', 'future_log']) ? $input['scope'] : 'daily';

        $entryDate = !empty($input['entry_date']) && Validator::isValidDate($input['entry_date']) ? $input['entry_date'] : null;
        $entryMonth = !empty($input['entry_month']) && Validator::isValidMonth($input['entry_month'])
            ? $input['entry_month']
            : ($entryDate ? substr($entryDate, 0, 7) : Clock::month());

        $endDate = $this->resolveEndDate($input['end_date'] ?? null, $entryDate);

        $content = Validator::nullableStr($input['content'] ?? null, 5000);
        $isSignificant = !empty($input['is_significant']) ? 1 : ($scope === 'future_log' || $scope === 'monthly' ? 1 : 0);

        $entryTime = Validator::nullableTime($input['entry_time'] ?? null);
        $repeat = $this->cleanRepeat($input['repeat_rule'] ?? 'none', $entryType, $entryDate, $endDate);
        if ($repeat !== 'none') {
            $endDate = null;
            $isSignificant = 1;
        }

        $stmt = $this->db->prepare(
            'INSERT INTO journal_entries (user_id, entry_type, scope, entry_date, end_date, entry_time, repeat_rule, entry_month, title, content, is_significant)
             VALUES (:uid, :etype, :scope, :edate, :eend, :etime, :rep, :emonth, :title, :content, :sig)'
        );
        $stmt->execute([
            ':uid'     => $userId,
            ':etype'   => $entryType,
            ':scope'   => $scope,
            ':edate'   => $entryDate,
            ':eend'    => $endDate,
            ':etime'   => $entryTime,
            ':rep'     => $repeat,
            ':emonth'  => $entryMonth,
            ':title'   => $title,
            ':content' => $content,
            ':sig'     => $isSignificant,
        ]);

        $id = (int)$this->db->lastInsertId();
        $get = $this->db->prepare('SELECT * FROM journal_entries WHERE id = :id AND user_id = :uid');
        $get->execute([':id' => $id, ':uid' => $userId]);
        return $get->fetch();
    }

    public function updateEntry(int $userId, int $entryId, array $input): array
    {
        $chk = $this->db->prepare('SELECT * FROM journal_entries WHERE id = :id AND user_id = :uid AND deleted_at IS NULL LIMIT 1');
        $chk->execute([':id' => $entryId, ':uid' => $userId]);
        $existing = $chk->fetch();
        if (!$existing) {
            Response::error('Journal entry not found.', 404);
        }

        $title = isset($input['title']) ? Validator::str($input['title'], 500) : $existing['title'];
        if ($title === '') {
            Response::error('Entry title cannot be empty.', 422);
        }
        $entryDate = array_key_exists('entry_date', $input)
            ? (Validator::isValidDate($input['entry_date']) ? $input['entry_date'] : null)
            : $existing['entry_date'];
        $entryMonth = !empty($input['entry_month']) && Validator::isValidMonth($input['entry_month'])
            ? $input['entry_month']
            : ($entryDate ? substr($entryDate, 0, 7) : $existing['entry_month']);
        $endDate = array_key_exists('end_date', $input)
            ? $this->resolveEndDate($input['end_date'], $entryDate)
            : ($existing['end_date'] !== null && $entryDate !== null && $existing['end_date'] > $entryDate ? $existing['end_date'] : null);
        $content = array_key_exists('content', $input) ? Validator::nullableStr($input['content'], 5000) : $existing['content'];
        $isSignificant = array_key_exists('is_significant', $input) ? (!empty($input['is_significant']) ? 1 : 0) : (int)$existing['is_significant'];

        $entryTime = array_key_exists('entry_time', $input) ? Validator::nullableTime($input['entry_time']) : $existing['entry_time'];
        $repeat = array_key_exists('repeat_rule', $input)
            ? $this->cleanRepeat($input['repeat_rule'], $existing['entry_type'], $entryDate, $endDate)
            : $existing['repeat_rule'];
        if ($repeat !== 'none') {
            $endDate = null;
            $isSignificant = 1;
        }

        $upd = $this->db->prepare(
            'UPDATE journal_entries SET title = :title, entry_date = :edate, end_date = :eend, entry_time = :etime, repeat_rule = :rep,
                    entry_month = :emonth, content = :content, is_significant = :sig
             WHERE id = :id AND user_id = :uid'
        );
        $upd->execute([
            ':title'   => $title,
            ':edate'   => $entryDate,
            ':eend'    => $endDate,
            ':etime'   => $entryTime,
            ':rep'     => $repeat,
            ':emonth'  => $entryMonth,
            ':content' => $content,
            ':sig'     => $isSignificant,
            ':id'      => $entryId,
            ':uid'     => $userId,
        ]);

        $chk->execute([':id' => $entryId, ':uid' => $userId]);
        return $chk->fetch();
    }

    /** Only a dated, single-day event can repeat. */
    private function cleanRepeat($raw, string $entryType, ?string $entryDate, ?string $endDate): string
    {
        if (!Validator::isValidEnum($raw, ['weekly', 'monthly', 'yearly'])) {
            return 'none';
        }
        if ($entryType !== 'event' || $entryDate === null) {
            return 'none';
        }
        if ($endDate !== null) {
            Response::error('An event that spans several days cannot also repeat. Remove the end date first.', 422);
        }
        return $raw;
    }

    /**
     * An end date is optional. It must be a real date on or after the start date;
     * an end date equal to the start date is just a single-day entry.
     */
    private function resolveEndDate($raw, ?string $startDate): ?string
    {
        if ($raw === null || $raw === '') {
            return null;
        }
        if (!is_string($raw) || !Validator::isValidDate($raw)) {
            Response::error('The end date is not a valid date.', 422);
        }
        if ($startDate === null) {
            Response::error('An end date needs a start date.', 422);
        }
        if ($raw < $startDate) {
            Response::error('The end date cannot be before the start date.', 422);
        }
        return $raw === $startDate ? null : $raw;
    }

    /** Remembers which of a day's events to show on the monthly calendar. */
    public function setHeadline(int $userId, string $date, int $entryId): array
    {
        if (!Validator::isValidDate($date)) {
            Response::error('Invalid date.', 422);
        }
        $chk = $this->db->prepare(
            'SELECT id FROM journal_entries
             WHERE id = :id AND user_id = :uid AND deleted_at IS NULL
               AND entry_date <= :d1 AND COALESCE(end_date, entry_date) >= :d2 LIMIT 1'
        );
        $chk->execute([':id' => $entryId, ':uid' => $userId, ':d1' => $date, ':d2' => $date]);
        if (!$chk->fetch()) {
            Response::error('That entry is not on this day.', 404);
        }
        $stmt = $this->db->prepare(
            'INSERT INTO day_headlines (user_id, day, entry_id) VALUES (:uid, :d, :eid)
             ON DUPLICATE KEY UPDATE entry_id = VALUES(entry_id)'
        );
        $stmt->execute([':uid' => $userId, ':d' => $date, ':eid' => $entryId]);
        return ['date' => $date, 'entry_id' => $entryId];
    }

    /** Mark an event or note cancelled (struck through, kept) or reinstate it. */
    public function setEntryCancelled(int $userId, int $entryId, bool $cancel, ?string $day = null): array
    {
        // A repeating event: cancel just this day's repeat and leave the rest of the series alone.
        if ($day !== null && Validator::isValidDate($day)) {
            $own = $this->db->prepare('SELECT id, repeat_rule FROM journal_entries WHERE id = :id AND user_id = :uid AND deleted_at IS NULL');
            $own->execute([':id' => $entryId, ':uid' => $userId]);
            $e = $own->fetch();
            if (!$e) {
                Response::error('Journal entry not found.', 404);
            }
            if ($e['repeat_rule'] !== 'none') {
                $at = (new RepeatService())->setSkipped($userId, $entryId, $day, $cancel);
                return ['id' => $entryId, 'cancelled_at' => $at];
            }
        }
        $stmt = $this->db->prepare(
            'UPDATE journal_entries SET cancelled_at = :c WHERE id = :id AND user_id = :uid AND deleted_at IS NULL'
        );
        $stmt->execute([':c' => $cancel ? Clock::utcNow() : null, ':id' => $entryId, ':uid' => $userId]);
        $chk = $this->db->prepare('SELECT id, cancelled_at FROM journal_entries WHERE id = :id AND user_id = :uid AND deleted_at IS NULL');
        $chk->execute([':id' => $entryId, ':uid' => $userId]);
        $row = $chk->fetch();
        if (!$row) {
            Response::error('Journal entry not found.', 404);
        }
        return $row;
    }

    public function deleteEntry(int $userId, int $entryId): void
    {
        // Soft delete: the entry moves to the Trash and can be restored.
        $stmt = $this->db->prepare('UPDATE journal_entries SET deleted_at = :now WHERE id = :id AND user_id = :uid AND deleted_at IS NULL');
        $stmt->execute([':now' => Clock::utcNow(), ':id' => $entryId, ':uid' => $userId]);
        if ($stmt->rowCount() === 0) {
            Response::error('Journal entry not found.', 404);
        }
    }

    public function getMood(int $userId, string $date): ?array
    {
        $stmt = $this->db->prepare('SELECT mood, note FROM day_moods WHERE user_id = :uid AND day = :d');
        $stmt->execute([':uid' => $userId, ':d' => $date]);
        $r = $stmt->fetch();
        return $r ? ['mood' => (int)$r['mood'], 'note' => $r['note']] : null;
    }

    /** One mood (1-5) and an optional line per day. A null mood clears the day. */
    public function setMood(int $userId, string $date, $mood, $note): ?array
    {
        if (!Validator::isValidDate($date)) {
            Response::error('Invalid date.', 422);
        }
        if ($date > Clock::today()) {
            Response::error('You can record a mood for today or a past day.', 422);
        }
        if ($mood === null || $mood === '' || (int)$mood === 0) {
            $d = $this->db->prepare('DELETE FROM day_moods WHERE user_id = :uid AND day = :d');
            $d->execute([':uid' => $userId, ':d' => $date]);
            return null;
        }
        $m = (int)$mood;
        if ($m < 1 || $m > 5) {
            Response::error('Mood must be between 1 and 5.', 422);
        }
        $stmt = $this->db->prepare(
            'INSERT INTO day_moods (user_id, day, mood, note) VALUES (:uid, :d, :m, :n)
             ON DUPLICATE KEY UPDATE mood = VALUES(mood), note = VALUES(note)'
        );
        $stmt->execute([':uid' => $userId, ':d' => $date, ':m' => $m, ':n' => Validator::nullableStr($note, 255)]);
        return $this->getMood($userId, $date);
    }

    public function saveReflection(int $userId, string $month, array $input): array
    {
        if (!Validator::isValidMonth($month)) {
            Response::error('Invalid month.', 422);
        }

        $stmt = $this->db->prepare(
            'INSERT INTO monthly_reflections (user_id, month_key, went_well, didnt_go_well, accomplished, learned, next_focus)
             VALUES (:uid, :m, :ww, :dgw, :acc, :lrn, :nf)
             ON DUPLICATE KEY UPDATE
               went_well = VALUES(went_well),
               didnt_go_well = VALUES(didnt_go_well),
               accomplished = VALUES(accomplished),
               learned = VALUES(learned),
               next_focus = VALUES(next_focus)'
        );
        $stmt->execute([
            ':uid' => $userId,
            ':m'   => $month,
            ':ww'  => Validator::nullableStr($input['went_well'] ?? null, 5000),
            ':dgw' => Validator::nullableStr($input['didnt_go_well'] ?? null, 5000),
            ':acc' => Validator::nullableStr($input['accomplished'] ?? null, 5000),
            ':lrn' => Validator::nullableStr($input['learned'] ?? null, 5000),
            ':nf'  => Validator::nullableStr($input['next_focus'] ?? null, 5000),
        ]);

        $get = $this->db->prepare('SELECT * FROM monthly_reflections WHERE user_id = :uid AND month_key = :m LIMIT 1');
        $get->execute([':uid' => $userId, ':m' => $month]);
        return $get->fetch();
    }
}

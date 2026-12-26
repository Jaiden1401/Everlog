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
            'SELECT id, entry_type, scope, entry_date, entry_month, title, content, is_significant, created_at
             FROM journal_entries
             WHERE user_id = :uid AND entry_date = :edate AND deleted_at IS NULL
             ORDER BY entry_type ASC, id ASC'
        );
        $stmt->execute([':uid' => $userId, ':edate' => $date]);
        $entries = $stmt->fetchAll();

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
            'SELECT id, entry_type, scope, entry_date, entry_month, title, content, is_significant, created_at
             FROM journal_entries
             WHERE user_id = :uid AND entry_month = :emonth AND deleted_at IS NULL
               AND (scope IN ("monthly", "future_log") OR is_significant = 1)
             ORDER BY COALESCE(entry_date, CONCAT(entry_month, "-01")) ASC, id ASC'
        );
        $eStmt->execute([':uid' => $userId, ':emonth' => $month]);
        $events = $eStmt->fetchAll();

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
        $gStmt = $this->db->prepare(
            'SELECT id, title, status, progress_pct, target_date FROM goals
             WHERE user_id = :uid AND goal_type = "monthly" AND target_month = :emonth AND deleted_at IS NULL
             ORDER BY id ASC'
        );
        $gStmt->execute([':uid' => $userId, ':emonth' => $month]);
        $monthlyGoals = $gStmt->fetchAll();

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
            'active_dates' => $activeDates,
            'goals'        => $monthlyGoals,
            'reflection'   => $reflection,
        ];
    }

    public function getFutureLog(int $userId, int $year): array
    {
        $stmt = $this->db->prepare(
            'SELECT id, entry_type, scope, entry_date, entry_month, title, content, is_significant, created_at
             FROM journal_entries
             WHERE user_id = :uid AND scope = "future_log" AND deleted_at IS NULL AND LEFT(entry_month, 4) = :yr
             ORDER BY entry_month ASC, COALESCE(entry_date, CONCAT(entry_month, "-01")) ASC, id ASC'
        );
        $stmt->execute([':uid' => $userId, ':yr' => (string)$year]);
        return $stmt->fetchAll();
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

        $content = Validator::nullableStr($input['content'] ?? null, 5000);
        $isSignificant = !empty($input['is_significant']) ? 1 : ($scope === 'future_log' || $scope === 'monthly' ? 1 : 0);

        $stmt = $this->db->prepare(
            'INSERT INTO journal_entries (user_id, entry_type, scope, entry_date, entry_month, title, content, is_significant)
             VALUES (:uid, :etype, :scope, :edate, :emonth, :title, :content, :sig)'
        );
        $stmt->execute([
            ':uid'     => $userId,
            ':etype'   => $entryType,
            ':scope'   => $scope,
            ':edate'   => $entryDate,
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
        $content = array_key_exists('content', $input) ? Validator::nullableStr($input['content'], 5000) : $existing['content'];
        $isSignificant = array_key_exists('is_significant', $input) ? (!empty($input['is_significant']) ? 1 : 0) : (int)$existing['is_significant'];

        $upd = $this->db->prepare(
            'UPDATE journal_entries SET title = :title, entry_date = :edate, entry_month = :emonth, content = :content, is_significant = :sig
             WHERE id = :id AND user_id = :uid'
        );
        $upd->execute([
            ':title'   => $title,
            ':edate'   => $entryDate,
            ':emonth'  => $entryMonth,
            ':content' => $content,
            ':sig'     => $isSignificant,
            ':id'      => $entryId,
            ':uid'     => $userId,
        ]);

        $chk->execute([':id' => $entryId, ':uid' => $userId]);
        return $chk->fetch();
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

<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Clock;
use Everlog\Core\Database;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use PDO;

/**
 * Weekly and monthly reviews: a calm pass over what is done, what is still open, and how things went.
 * The prompt appears on Sunday (and Monday) for the week, and on the last day of the month (and the
 * first three days of the next). Finishing or skipping a review keeps the prompt quiet for that period.
 */
class ReviewService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    /** Which reviews are due right now (for the banner). */
    public function status(int $userId): array
    {
        $today = Clock::today();
        $dt = new \DateTimeImmutable($today);

        // Weekly: the last day of the week (the day before the week starts), or the day after it.
        $weekStart = $this->weekStart($userId);
        $endDow = ($weekStart + 6) % 7;                       // 0 = Sunday ... 6 = Saturday
        $sinceEnd = (((int)$dt->format('w')) - $endDow + 7) % 7;
        $weekKey = $dt->modify('-' . $sinceEnd . ' days')->format('Y-m-d');
        $weeklyDue = $sinceEnd <= 1;

        // Monthly: the last day of the month, or the first three days of the next.
        $day = (int)$dt->format('j');
        $isLastDay = $today === $dt->format('Y-m-t');
        if ($isLastDay) {
            $monthKey = $dt->format('Y-m');
            $monthlyDue = true;
        } elseif ($day <= 3) {
            $monthKey = $dt->modify('first day of last month')->format('Y-m');
            $monthlyDue = true;
        } else {
            $monthKey = $dt->format('Y-m');
            $monthlyDue = false;
        }

        $handled = $this->handledKeys($userId, [$weekKey, $monthKey]);
        return [
            'weekly'  => ['due' => $weeklyDue && !isset($handled['weekly'][$weekKey]), 'key' => $weekKey],
            'monthly' => ['due' => $monthlyDue && !isset($handled['monthly'][$monthKey]), 'key' => $monthKey],
        ];
    }

    /** The day the user's week starts on: 0 = Sunday ... 6 = Saturday. */
    private function weekStart(int $userId): int
    {
        $stmt = $this->db->prepare('SELECT week_start_day FROM user_settings WHERE user_id = :u');
        $stmt->execute([':u' => $userId]);
        $v = $stmt->fetchColumn();
        return ($v === false || $v === null) ? 1 : max(0, min(6, (int)$v));
    }

    /** The last day of the week that contains (or follows) $date, given the week's first day. */
    private function weekEndOnOrAfter(string $date, int $weekStart): string
    {
        $dt = new \DateTimeImmutable($date);
        $endDow = ($weekStart + 6) % 7;
        $ahead = ($endDow - (int)$dt->format('w') + 7) % 7;
        return $dt->modify('+' . $ahead . ' days')->format('Y-m-d');
    }

    private function handledKeys(int $userId, array $keys): array
    {
        $in = implode(',', array_fill(0, count($keys), '?'));
        $stmt = $this->db->prepare("SELECT kind, period_key FROM review_log WHERE user_id = ? AND period_key IN ($in)");
        $stmt->execute(array_merge([$userId], $keys));
        $out = ['weekly' => [], 'monthly' => []];
        foreach ($stmt->fetchAll() as $r) {
            $out[$r['kind']][$r['period_key']] = true;
        }
        return $out;
    }

    /** Everything the review page shows for a week (key = its last day) or a month (key = YYYY-MM). */
    public function getReview(int $userId, string $kind, string $key): array
    {
        $today = Clock::today();
        if ($kind === 'weekly') {
            if (!Validator::isValidDate($key)) {
                Response::error('Invalid week.', 422);
            }
            // Weeks follow the day the user chose in Settings; the key is always the week's last day.
            $key = $this->weekEndOnOrAfter($key, $this->weekStart($userId));
            $to = min($key, $today);
            $from = (new \DateTimeImmutable($key))->modify('-6 days')->format('Y-m-d');
        } elseif ($kind === 'monthly') {
            if (!Validator::isValidMonth($key)) {
                Response::error('Invalid month.', 422);
            }
            $from = $key . '-01';
            $to = min(date('Y-m-t', strtotime($from)), $today);
        } else {
            Response::error('Unknown review.', 422);
        }

        $days = (int)((strtotime($to) - strtotime($from)) / 86400) + 1;

        // Tasks finished in the period.
        $done = $this->db->prepare(
            'SELECT t.id, t.title, DATE(o.completed_at) AS done_on
             FROM task_occurrences o INNER JOIN tasks t ON t.id = o.task_id
             WHERE o.user_id = :uid AND o.status = "completed" AND t.deleted_at IS NULL
               AND DATE(o.completed_at) BETWEEN :f AND :t
             GROUP BY t.id, t.title, DATE(o.completed_at)
             ORDER BY done_on DESC, t.id DESC LIMIT 200'
        );
        $done->execute([':uid' => $userId, ':f' => $from, ':t' => $to]);
        $doneRows = $done->fetchAll();

        // Everything still open up to the end of the period (days up to then, and monthly lists up to that month).
        $endMonth = substr($to, 0, 7);
        $open = array_values(array_filter(
            (new TaskService())->getOpenTasks($userId),
            static fn($t) => $t['occurrence_type'] === 'daily'
                ? $t['occurrence_date'] <= $to
                : $t['occurrence_month'] <= $endMonth
        ));

        // Habits.
        $hStmt = $this->db->prepare(
            'SELECT h.id, h.name, h.icon, h.color, h.habit_type,
                    COALESCE(SUM(l.status = "completed"), 0) AS completed,
                    COALESCE(SUM(l.status = "partial"), 0) AS partial,
                    COALESCE(SUM(l.status = "relapse"), 0) AS relapse
             FROM habits h
             LEFT JOIN habit_logs l ON l.habit_id = h.id AND l.user_id = h.user_id AND l.log_date BETWEEN :f AND :t
             WHERE h.user_id = :uid AND h.status = "active" AND h.deleted_at IS NULL
             GROUP BY h.id, h.name, h.icon, h.color, h.habit_type
             ORDER BY h.id ASC'
        );
        $hStmt->execute([':uid' => $userId, ':f' => $from, ':t' => $to]);
        $habits = array_map(static fn($h) => [
            'id' => (int)$h['id'], 'name' => $h['name'], 'icon' => $h['icon'], 'color' => $h['color'], 'habit_type' => $h['habit_type'],
            'done' => (float)$h['completed'] + 0.5 * (float)$h['partial'], 'relapse' => (int)$h['relapse'],
        ], $hStmt->fetchAll());

        // Mood.
        $mStmt = $this->db->prepare('SELECT day, mood FROM day_moods WHERE user_id = :uid AND day BETWEEN :f AND :t ORDER BY day ASC');
        $mStmt->execute([':uid' => $userId, ':f' => $from, ':t' => $to]);
        $moods = array_map(static fn($m) => ['day' => $m['day'], 'mood' => (int)$m['mood']], $mStmt->fetchAll());

        // Events in the period (including repeats).
        $eStmt = $this->db->prepare(
            'SELECT id, entry_type, entry_date, end_date, entry_time, repeat_rule, title, cancelled_at
             FROM journal_entries
             WHERE user_id = :uid AND deleted_at IS NULL AND entry_type = "event" AND entry_date IS NOT NULL
               AND entry_date <= :t AND COALESCE(end_date, entry_date) >= :f
             ORDER BY entry_date ASC, entry_time ASC LIMIT 60'
        );
        $eStmt->execute([':uid' => $userId, ':f' => $from, ':t' => $to]);
        $repeats = new RepeatService();
        $events = array_merge($repeats->decorate($userId, $eStmt->fetchAll()), $repeats->occurrencesBetween($userId, $from, $to));
        usort($events, static fn($a, $b) => strcmp($a['entry_date'] . ($a['entry_time'] ?? ''), $b['entry_date'] . ($b['entry_time'] ?? '')));
        $events = array_values(array_filter($events, static fn($e) => empty($e['cancelled_at'])));

        // Goals in play (this month's, for a monthly review).
        $goalService = new GoalService();
        $goals = $kind === 'monthly'
            ? $goalService->goalsForMonth($userId, $key)
            : array_values(array_filter($goalService->listGoals($userId), static fn($g) => in_array($g['status'], ['in_progress', 'not_started'], true)));
        $goals = array_map(static fn($g) => [
            'id' => (int)$g['id'], 'title' => $g['title'], 'goal_type' => $g['goal_type'], 'status' => $g['status'], 'progress_pct' => (int)$g['progress_pct'],
        ], array_values(array_filter($goals, static fn($g) => !in_array($g['status'], ['completed', 'abandoned'], true))));

        $reflection = null;
        if ($kind === 'monthly') {
            $r = $this->db->prepare('SELECT went_well, didnt_go_well, accomplished, learned, next_focus FROM monthly_reflections WHERE user_id = :u AND month_key = :m');
            $r->execute([':u' => $userId, ':m' => $key]);
            $reflection = $r->fetch() ?: null;
        }

        $log = $this->db->prepare('SELECT status, note FROM review_log WHERE user_id = :u AND kind = :k AND period_key = :p');
        $log->execute([':u' => $userId, ':k' => $kind, ':p' => $key]);

        return [
            'kind'       => $kind,
            'key'        => $key,
            'from'       => $from,
            'to'         => $to,
            'days'       => $days,
            'tasks_done' => ['count' => count($doneRows), 'items' => array_slice($doneRows, 0, 12)],
            'open_tasks' => array_slice($open, 0, 80),
            'open_total' => count($open),
            'habits'     => $habits,
            'moods'      => $moods,
            'events'     => array_slice($events, 0, 12),
            'goals'      => $goals,
            'reflection' => $reflection,
            'log'        => $log->fetch() ?: null,
        ];
    }

    /** Mark a review finished (or skipped). Finishing a week also quiets that week's Sunday prompt. */
    public function finish(int $userId, string $kind, string $key, string $status, $note): array
    {
        if (!in_array($kind, ['weekly', 'monthly'], true) || !in_array($status, ['done', 'skipped'], true)) {
            Response::error('Invalid review.', 422);
        }
        if ($kind === 'weekly' ? !Validator::isValidDate($key) : !Validator::isValidMonth($key)) {
            Response::error('Invalid period.', 422);
        }
        if ($kind === 'weekly') {
            $key = $this->weekEndOnOrAfter($key, $this->weekStart($userId));
        }
        $keys = [$key];
        $stmt = $this->db->prepare(
            'INSERT INTO review_log (user_id, kind, period_key, status, note) VALUES (:u, :k, :p, :s, :n)
             ON DUPLICATE KEY UPDATE status = VALUES(status), note = VALUES(note)'
        );
        foreach ($keys as $k) {
            $stmt->execute([':u' => $userId, ':k' => $kind, ':p' => $k, ':s' => $status, ':n' => Validator::nullableStr($note, 5000)]);
        }
        return $this->status($userId);
    }
}

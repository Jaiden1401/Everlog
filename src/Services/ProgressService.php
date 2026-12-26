<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Clock;
use Everlog\Core\Database;
use PDO;

/** The "how far have I come" overview: habits, goals and activity over the last 12 months. */
class ProgressService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    /** Every month that has a written reflection, newest first. */
    public function reflections(int $userId): array
    {
        $stmt = $this->db->prepare(
            'SELECT month_key, went_well, didnt_go_well, accomplished, learned, next_focus
             FROM monthly_reflections
             WHERE user_id = :uid
               AND (COALESCE(went_well, "") != "" OR COALESCE(didnt_go_well, "") != "" OR COALESCE(accomplished, "") != ""
                    OR COALESCE(learned, "") != "" OR COALESCE(next_focus, "") != "")
             ORDER BY month_key DESC LIMIT 120'
        );
        $stmt->execute([':uid' => $userId]);
        return array_map(static fn($r) => [
            'month'         => $r['month_key'],
            'went_well'     => $r['went_well'],
            'didnt_go_well' => $r['didnt_go_well'],
            'accomplished'  => $r['accomplished'],
            'learned'       => $r['learned'],
            'next_focus'    => $r['next_focus'],
        ], $stmt->fetchAll());
    }

    public function overview(int $userId): array
    {
        $today = Clock::today();
        $months = [];
        for ($i = 11; $i >= 0; $i--) {
            $months[] = date('Y-m', strtotime(substr($today, 0, 7) . '-01 -' . $i . ' months'));
        }
        $since = $months[0] . '-01';

        // Habits: share of days done each month.
        $habitSvc = new HabitService();
        $habits = [];
        foreach ($habitSvc->listAll($userId) as $h) {
            if ($h['status'] === 'archived') {
                continue;
            }
            $hist = $habitSvc->history($userId, (int)$h['id']);
            $byMonth = [];
            foreach ($hist['months'] as $row) {
                $byMonth[$row['month']] = $row['pct'];
            }
            $series = [];
            foreach ($months as $m) {
                $series[] = ['month' => $m, 'pct' => $byMonth[$m] ?? null];
            }
            $habits[] = [
                'id' => (int)$h['id'], 'name' => $h['name'], 'icon' => $h['icon'], 'color' => $h['color'], 'status' => $h['status'],
                'series' => $series, 'totals' => $hist['totals'],
            ];
        }

        // Goals.
        $goals = (new GoalService())->listGoals($userId);
        $counts = ['not_started' => 0, 'in_progress' => 0, 'paused' => 0, 'completed' => 0, 'abandoned' => 0];
        foreach ($goals as $g) {
            $counts[$g['status']] = ($counts[$g['status']] ?? 0) + 1;
        }
        $active = [];
        $done = [];
        foreach ($goals as $g) {
            if (in_array($g['status'], ['in_progress', 'not_started', 'paused'], true)) {
                $u = $this->db->prepare(
                    "SELECT DATE(created_at) AS d, progress_pct AS pct FROM goal_updates
                     WHERE goal_id = ? AND user_id = ? AND progress_pct IS NOT NULL ORDER BY created_at ASC, id ASC"
                );
                $u->execute([(int)$g['id'], $userId]);
                $active[] = [
                    'id' => (int)$g['id'], 'title' => $g['title'], 'goal_type' => $g['goal_type'],
                    'progress_pct' => (int)$g['progress_pct'], 'habit' => $g['habit_progress']['habit']['name'] ?? null,
                    'series' => $u->fetchAll(),
                ];
            } elseif ($g['status'] === 'completed') {
                $done[] = ['id' => (int)$g['id'], 'title' => $g['title'], 'completed_at' => $g['completed_at']];
            }
        }
        usort($done, fn($a, $b) => strcmp((string)$b['completed_at'], (string)$a['completed_at']));

        // Activity per month.
        $activity = [];
        foreach ($months as $m) {
            $activity[$m] = ['month' => $m, 'tasks_done' => 0, 'thoughts' => 0, 'entries' => 0];
        }
        $q = $this->db->prepare(
            "SELECT DATE_FORMAT(o.completed_at, '%Y-%m') AS m, COUNT(DISTINCT o.task_id) AS n
             FROM task_occurrences o JOIN tasks t ON t.id = o.task_id
             WHERE o.user_id = ? AND t.deleted_at IS NULL AND o.status = 'completed' AND o.completed_at >= ? GROUP BY m"
        );
        $q->execute([$userId, $since]);
        foreach ($q->fetchAll() as $r) if (isset($activity[$r['m']])) $activity[$r['m']]['tasks_done'] = (int)$r['n'];

        $q = $this->db->prepare(
            "SELECT DATE_FORMAT(captured_at, '%Y-%m') AS m, COUNT(*) AS n FROM thoughts
             WHERE user_id = ? AND deleted_at IS NULL AND captured_at >= ? GROUP BY m"
        );
        $q->execute([$userId, $since]);
        foreach ($q->fetchAll() as $r) if (isset($activity[$r['m']])) $activity[$r['m']]['thoughts'] = (int)$r['n'];

        $q = $this->db->prepare(
            "SELECT entry_month AS m, COUNT(*) AS n FROM journal_entries
             WHERE user_id = ? AND deleted_at IS NULL AND entry_month >= ? GROUP BY entry_month"
        );
        $q->execute([$userId, $months[0]]);
        foreach ($q->fetchAll() as $r) if (isset($activity[$r['m']])) $activity[$r['m']]['entries'] = (int)$r['n'];

        return [
            'months'   => $months,
            'habits'   => $habits,
            'goals'    => ['counts' => $counts, 'active' => $active, 'completed' => $done],
            'activity' => array_values($activity),
        ];
    }
}

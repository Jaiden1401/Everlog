<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Database;
use PDO;

class ArchiveService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    public function getArchiveIndex(int $userId): array
    {
        $stmt = $this->db->prepare(
            'SELECT DISTINCT month_key FROM (
                SELECT o.occurrence_month AS month_key FROM task_occurrences o INNER JOIN tasks tk ON tk.id = o.task_id AND tk.deleted_at IS NULL WHERE o.user_id = :u1 AND o.occurrence_month IS NOT NULL
                UNION
                SELECT entry_month AS month_key FROM journal_entries WHERE user_id = :u2 AND entry_month IS NOT NULL AND deleted_at IS NULL
                UNION
                SELECT month_key FROM monthly_reflections WHERE user_id = :u3
                UNION
                SELECT target_month AS month_key FROM goals WHERE user_id = :u4 AND target_month IS NOT NULL AND deleted_at IS NULL
                UNION
                SELECT DATE_FORMAT(log_date, "%Y-%m") AS month_key FROM habit_logs WHERE user_id = :u5 AND habit_id IN (SELECT id FROM habits WHERE deleted_at IS NULL)
            ) AS months
            ORDER BY month_key DESC'
        );
        $stmt->execute([
            ':u1' => $userId,
            ':u2' => $userId,
            ':u3' => $userId,
            ':u4' => $userId,
            ':u5' => $userId,
        ]);
        $months = array_column($stmt->fetchAll(), 'month_key');

        $yStmt = $this->db->prepare(
            'SELECT DISTINCT target_year FROM goals WHERE user_id = :u1 AND target_year IS NOT NULL AND deleted_at IS NULL
             ORDER BY target_year DESC'
        );
        $yStmt->execute([':u1' => $userId]);
        $goalYears = array_map('intval', array_column($yStmt->fetchAll(), 'target_year'));

        $byYear = [];
        foreach ($months as $m) {
            $yr = (int)substr($m, 0, 4);
            $byYear[$yr][] = $m;
        }
        foreach ($goalYears as $yr) {
            if (!isset($byYear[$yr])) {
                $byYear[$yr] = [];
            }
        }
        krsort($byYear);

        return ['years' => $byYear];
    }

    public function search(int $userId, string $query): array
    {
        $q = trim($query);
        if ($q === '') {
            return ['tasks' => [], 'entries' => [], 'goals' => [], 'thoughts' => []];
        }
        $like = '%' . $q . '%';

        $tStmt = $this->db->prepare(
            'SELECT id, title, priority, status, origin_type, origin_date, origin_month, due_date, completed_at
             FROM tasks WHERE user_id = :uid AND deleted_at IS NULL AND (title LIKE :q1 OR notes LIKE :q2)
             ORDER BY created_at DESC LIMIT 30'
        );
        $tStmt->execute([':uid' => $userId, ':q1' => $like, ':q2' => $like]);

        $eStmt = $this->db->prepare(
            'SELECT id, entry_type, scope, entry_date, entry_month, title, content
             FROM journal_entries WHERE user_id = :uid AND deleted_at IS NULL AND (title LIKE :q1 OR content LIKE :q2)
             ORDER BY COALESCE(entry_date, CONCAT(entry_month, "-01")) DESC LIMIT 30'
        );
        $eStmt->execute([':uid' => $userId, ':q1' => $like, ':q2' => $like]);

        $gStmt = $this->db->prepare(
            'SELECT id, goal_type, target_year, target_month, title, status, progress_pct
             FROM goals WHERE user_id = :uid AND deleted_at IS NULL AND (title LIKE :q1 OR description LIKE :q2)
             ORDER BY updated_at DESC LIMIT 20'
        );
        $gStmt->execute([':uid' => $userId, ':q1' => $like, ':q2' => $like]);

        $thStmt = $this->db->prepare(
            'SELECT id, title, content, is_pinned, captured_at
             FROM thoughts WHERE user_id = :uid AND deleted_at IS NULL AND (title LIKE :q1 OR content LIKE :q2)
             ORDER BY captured_at DESC LIMIT 20'
        );
        $thStmt->execute([':uid' => $userId, ':q1' => $like, ':q2' => $like]);

        return [
            'tasks'    => $tStmt->fetchAll(),
            'entries'  => $eStmt->fetchAll(),
            'goals'    => $gStmt->fetchAll(),
            'thoughts' => $thStmt->fetchAll(),
        ];
    }
}

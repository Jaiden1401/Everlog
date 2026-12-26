<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Clock;
use Everlog\Core\Database;
use PDO;

/**
 * Looks across everything the user has written: tasks, events and notes, thoughts,
 * goals and habits. A query starting with "#" is a tag search: it matches #hashtags
 * written anywhere in the text, and the tags on thoughts.
 * Also finds what happened on this day in earlier years.
 */
class SearchService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    private function like(string $q): string
    {
        return '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q) . '%';
    }

    public function search(int $userId, string $q, int $limit = 12): array
    {
        $q = trim($q);
        $out = ['query' => $q, 'tasks' => [], 'entries' => [], 'thoughts' => [], 'goals' => [], 'habits' => []];
        if (mb_strlen($q) < 2) {
            return $out;
        }
        $like = $this->like($q);
        $limit = max(1, min(30, $limit));

        $stmt = $this->db->prepare(
            "SELECT id, title, status, priority, origin_type, origin_date, origin_month, due_date
             FROM tasks WHERE user_id = ? AND deleted_at IS NULL AND (title LIKE ? OR notes LIKE ?)
             ORDER BY (status = 'open') DESC, COALESCE(origin_date, due_date) DESC, id DESC LIMIT $limit"
        );
        $stmt->execute([$userId, $like, $like]);
        $out['tasks'] = $stmt->fetchAll();

        $stmt = $this->db->prepare(
            "SELECT id, entry_type, scope, entry_date, end_date, entry_month, title, content
             FROM journal_entries WHERE user_id = ? AND deleted_at IS NULL AND (title LIKE ? OR content LIKE ?)
             ORDER BY COALESCE(entry_date, CONCAT(entry_month, '-01')) DESC, id DESC LIMIT $limit"
        );
        $stmt->execute([$userId, $like, $like]);
        $out['entries'] = array_map([$this, 'snippetRow'], $stmt->fetchAll());

        $tagName = $q[0] === '#' ? strtolower(ltrim($q, '#')) : strtolower($q);
        $stmt = $this->db->prepare(
            "SELECT t.id, t.title, t.content, t.captured_at FROM thoughts t
             WHERE t.user_id = ? AND t.deleted_at IS NULL
               AND (t.title LIKE ? OR t.content LIKE ? OR t.category LIKE ?
                    OR EXISTS (SELECT 1 FROM thought_tags tt JOIN tags tg ON tg.id = tt.tag_id
                               WHERE tt.thought_id = t.id AND tg.user_id = ? AND tg.name = ?))
             ORDER BY t.captured_at DESC LIMIT $limit"
        );
        $stmt->execute([$userId, $like, $like, $like, $userId, $tagName]);
        $out['thoughts'] = array_map([$this, 'snippetRow'], $stmt->fetchAll());

        $stmt = $this->db->prepare(
            "SELECT id, title, goal_type, status, target_year, target_month, progress_pct
             FROM goals WHERE user_id = ? AND deleted_at IS NULL AND (title LIKE ? OR description LIKE ?)
             ORDER BY id DESC LIMIT $limit"
        );
        $stmt->execute([$userId, $like, $like]);
        $out['goals'] = $stmt->fetchAll();

        $stmt = $this->db->prepare(
            "SELECT id, name, status, habit_type FROM habits
             WHERE user_id = ? AND deleted_at IS NULL AND (name LIKE ? OR description LIKE ?)
             ORDER BY id DESC LIMIT $limit"
        );
        $stmt->execute([$userId, $like, $like]);
        $out['habits'] = $stmt->fetchAll();

        return $out;
    }

    /** Short preview of the body text, centred loosely on the start. */
    private function snippetRow(array $row): array
    {
        if (isset($row['content']) && $row['content'] !== null) {
            $text = trim(preg_replace('/\s+/', ' ', (string)$row['content']));
            $row['content'] = mb_strlen($text) > 160 ? mb_substr($text, 0, 160) . '…' : $text;
        }
        return $row;
    }

    /** What happened on this calendar day in each of the past years (only years with something). */
    public function onThisDay(int $userId, ?string $today = null, int $yearsBack = 10): array
    {
        $today = $today ?: Clock::today();
        $y = (int)substr($today, 0, 4);
        $m = (int)substr($today, 5, 2);
        $d = (int)substr($today, 8, 2);

        $out = [];
        for ($i = 1; $i <= $yearsBack; $i++) {
            $yy = $y - $i;
            if ($yy < 1900 || !checkdate($m, $d, $yy)) {
                continue;
            }
            $date = sprintf('%04d-%02d-%02d', $yy, $m, $d);

            $e = $this->db->prepare(
                "SELECT id, entry_type, scope, title, entry_date, end_date FROM journal_entries
                 WHERE user_id = ? AND deleted_at IS NULL AND scope <> 'monthly' AND entry_date IS NOT NULL
                   AND entry_date <= ? AND COALESCE(end_date, entry_date) >= ? ORDER BY id LIMIT 10"
            );
            $e->execute([$userId, $date, $date]);

            $t = $this->db->prepare(
                "SELECT id, title, content FROM thoughts
                 WHERE user_id = ? AND deleted_at IS NULL AND DATE(captured_at) = ? ORDER BY id LIMIT 10"
            );
            $t->execute([$userId, $date]);

            $k = $this->db->prepare(
                "SELECT DISTINCT tk.id, tk.title FROM task_occurrences o JOIN tasks tk ON tk.id = o.task_id
                 WHERE o.user_id = ? AND tk.deleted_at IS NULL AND o.status = 'completed' AND DATE(o.completed_at) = ?
                 LIMIT 10"
            );
            $k->execute([$userId, $date]);

            $entries = $e->fetchAll();
            $thoughts = array_map([$this, 'snippetRow'], $t->fetchAll());
            $tasks = $k->fetchAll();
            if ($entries || $thoughts || $tasks) {
                $out[] = ['years_ago' => $i, 'date' => $date, 'entries' => $entries, 'thoughts' => $thoughts, 'tasks' => $tasks];
            }
        }
        return $out;
    }
}

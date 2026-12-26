<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Database;
use Everlog\Core\Response;
use PDO;

/**
 * Soft delete, restore and permanent purge for every user-deletable item type.
 * Soft delete only sets deleted_at, so history, links and logs stay intact and
 * "Undo" / "Restore" bring everything back exactly as it was.
 */
class TrashService
{
    /** type => [table, SQL label expression, SQL detail expression, human type label] */
    private const TYPES = [
        'task'       => ['tasks',            'title',                                   'COALESCE(due_date, origin_date, origin_month)', 'Task'],
        'goal'       => ['goals',            'title',                                   'COALESCE(target_month, CAST(target_year AS CHAR), target_timeframe)', 'Goal'],
        'milestone'  => ['goal_milestones',  'title',                                   'NULL', 'Milestone'],
        'habit'      => ['habits',           'name',                                    'NULL', 'Habit'],
        'entry'      => ['journal_entries',  'title',                                   'COALESCE(entry_date, entry_month)', 'Entry'],
        'thought'    => ['thoughts',         "COALESCE(NULLIF(title, ''), LEFT(content, 80))", 'DATE(captured_at)', 'Thought'],
        'recurrence' => ['recurrence_rules', 'title',                                   'frequency', 'Recurring task'],
    ];

    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    private function meta(string $type): array
    {
        if (!isset(self::TYPES[$type])) {
            Response::error('Unknown item type.', 422);
        }
        return self::TYPES[$type];
    }

    public function softDelete(int $userId, string $type, int $id): array
    {
        [$table, $labelSql] = $this->meta($type);
        $stmt = $this->db->prepare(
            "UPDATE `$table` SET deleted_at = :now WHERE id = :id AND user_id = :uid AND deleted_at IS NULL"
        );
        $stmt->execute([':now' => gmdate('Y-m-d H:i:s'), ':id' => $id, ':uid' => $userId]);
        if ($stmt->rowCount() === 0) {
            Response::error('Item not found.', 404);
        }
        return ['type' => $type, 'id' => $id];
    }

    public function restore(int $userId, string $type, int $id): array
    {
        [$table] = $this->meta($type);
        $stmt = $this->db->prepare(
            "UPDATE `$table` SET deleted_at = NULL WHERE id = :id AND user_id = :uid AND deleted_at IS NOT NULL"
        );
        $stmt->execute([':id' => $id, ':uid' => $userId]);
        if ($stmt->rowCount() === 0) {
            Response::error('Item not found in trash.', 404);
        }
        return ['type' => $type, 'id' => $id];
    }

    /** Permanent delete. Only items already in the trash can be purged. */
    public function purge(int $userId, string $type, int $id): void
    {
        [$table] = $this->meta($type);
        $stmt = $this->db->prepare(
            "DELETE FROM `$table` WHERE id = :id AND user_id = :uid AND deleted_at IS NOT NULL"
        );
        $stmt->execute([':id' => $id, ':uid' => $userId]);
        if ($stmt->rowCount() === 0) {
            Response::error('Item not found in trash.', 404);
        }
    }

    public function emptyTrash(int $userId): int
    {
        $count = 0;
        $this->db->beginTransaction();
        try {
            // Children before parents so foreign keys never block a purge.
            foreach (['milestone', 'entry', 'thought', 'habit', 'goal', 'task', 'recurrence'] as $type) {
                [$table] = self::TYPES[$type];
                $stmt = $this->db->prepare("DELETE FROM `$table` WHERE user_id = :uid AND deleted_at IS NOT NULL");
                $stmt->execute([':uid' => $userId]);
                $count += $stmt->rowCount();
            }
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
        return $count;
    }

    public function listTrash(int $userId): array
    {
        $items = [];
        foreach (self::TYPES as $type => [$table, $labelSql, $detailSql, $typeLabel]) {
            $stmt = $this->db->prepare(
                "SELECT id, $labelSql AS label, $detailSql AS detail, deleted_at
                 FROM `$table` WHERE user_id = :uid AND deleted_at IS NOT NULL"
            );
            $stmt->execute([':uid' => $userId]);
            foreach ($stmt->fetchAll() as $row) {
                $items[] = [
                    'type'       => $type,
                    'type_label' => $typeLabel,
                    'id'         => (int)$row['id'],
                    'label'      => (string)$row['label'],
                    'detail'     => $row['detail'],
                    'deleted_at' => $row['deleted_at'],
                ];
            }
        }
        usort($items, fn($a, $b) => strcmp((string)$b['deleted_at'], (string)$a['deleted_at']));
        return $items;
    }
}

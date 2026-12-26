<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Clock;
use Everlog\Core\Database;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use PDO;

class TaskService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    public function createTask(int $userId, array $input): array
    {
        $title = Validator::str($input['title'] ?? '', 500);
        if ($title === '') {
            Response::error('Task title is required.', 422);
        }

        $notes = Validator::nullableStr($input['notes'] ?? null, 5000);
        $priority = Validator::isValidEnum($input['priority'] ?? '', ['high', 'medium', 'low'])
            ? $input['priority']
            : 'medium';

        $originType = Validator::isValidEnum($input['origin_type'] ?? '', ['daily', 'monthly', 'recurring', 'quick_add'])
            ? $input['origin_type']
            : 'daily';

        $dueDate = !empty($input['due_date']) && Validator::isValidDate($input['due_date']) ? $input['due_date'] : null;
        $originDate = !empty($input['origin_date']) && Validator::isValidDate($input['origin_date']) ? $input['origin_date'] : null;
        $originMonth = !empty($input['origin_month']) && Validator::isValidMonth($input['origin_month']) ? $input['origin_month'] : null;

        if ($originType === 'daily' && $originDate === null) {
            $originDate = $dueDate ?: Clock::today();
        }
        if ($originMonth === null) {
            $originMonth = $originDate ? substr($originDate, 0, 7) : ($dueDate ? substr($dueDate, 0, 7) : Clock::month());
        }

        $this->db->beginTransaction();
        try {
            $stmt = $this->db->prepare(
                'INSERT INTO tasks (user_id, title, notes, priority, origin_type, origin_date, origin_month, due_date, status)
                 VALUES (:uid, :title, :notes, :prio, :otype, :odate, :omonth, :due, "open")'
            );
            $stmt->execute([
                ':uid'    => $userId,
                ':title'  => $title,
                ':notes'  => $notes,
                ':prio'   => $priority,
                ':otype'  => $originType,
                ':odate'  => $originDate,
                ':omonth' => $originMonth,
                ':due'    => $dueDate,
            ]);
            $taskId = (int)$this->db->lastInsertId();

            $this->addHistory($userId, $taskId, 'created', null, $originDate, null, $originType, 'Task created');

            if ($originType === 'monthly') {
                $this->insertOccurrence($userId, $taskId, 'monthly', null, $originMonth);
                if ($dueDate !== null) {
                    $this->insertOccurrence($userId, $taskId, 'daily', $dueDate, substr($dueDate, 0, 7));
                    $this->addHistory($userId, $taskId, 'scheduled', null, $dueDate, 'monthly', 'daily', 'Scheduled via due date');
                }
            } else {
                $targetDate = $originDate ?: ($dueDate ?: Clock::today());
                $this->insertOccurrence($userId, $taskId, 'daily', $targetDate, substr($targetDate, 0, 7));
            }

            $this->db->commit();
            return $this->getTaskDetails($userId, $taskId);
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    public function getDailyOccurrences(int $userId, string $date): array
    {
        if (!Validator::isValidDate($date)) {
            Response::error('Invalid date.', 422);
        }

        // Generate any due recurring tasks up to this date (if <= today + 1 day)
        $maxGen = Clock::tomorrow();
        if ($date <= $maxGen) {
            $this->generateDueRecurringTasks($userId, $date);
        }

        $stmt = $this->db->prepare(
            'SELECT o.id AS occurrence_id, o.task_id, o.occurrence_type, o.occurrence_date, o.occurrence_month,
                    o.status AS occurrence_status, o.migrated_to_occurrence_id, o.completed_at AS occurrence_completed_at,
                    o.sort_order,
                    t.title, t.notes, t.priority, t.origin_type, t.origin_date, t.origin_month, t.due_date,
                    t.recurrence_rule_id, t.status AS task_status, t.created_at
             FROM task_occurrences o
             INNER JOIN tasks t ON t.id = o.task_id
             WHERE o.user_id = :uid AND o.occurrence_date = :odate AND o.occurrence_type = "daily"
               AND t.deleted_at IS NULL
             ORDER BY FIELD(t.priority, "high", "medium", "low"), o.sort_order ASC, o.id ASC'
        );
        $stmt->execute([':uid' => $userId, ':odate' => $date]);
        return $stmt->fetchAll();
    }

    public function getMonthlyTasks(int $userId, string $month): array
    {
        if (!Validator::isValidMonth($month)) {
            Response::error('Invalid month.', 422);
        }

        $stmt = $this->db->prepare(
            'SELECT o.id AS occurrence_id, o.task_id, o.occurrence_type, o.occurrence_month,
                    o.status AS occurrence_status, o.completed_at AS occurrence_completed_at,
                    t.title, t.notes, t.priority, t.origin_type, t.origin_date, t.origin_month, t.due_date,
                    t.status AS task_status, t.created_at,
                    (SELECT MIN(d.occurrence_date) FROM task_occurrences d
                     WHERE d.task_id = t.id AND d.occurrence_type = "daily" AND d.status = "open") AS scheduled_date,
                    (SELECT COUNT(*) FROM task_occurrences d2
                     WHERE d2.task_id = t.id AND d2.occurrence_type = "daily") AS daily_count
             FROM task_occurrences o
             INNER JOIN tasks t ON t.id = o.task_id
             WHERE o.user_id = :uid AND o.occurrence_month = :omonth AND o.occurrence_type = "monthly"
               AND t.deleted_at IS NULL
             ORDER BY FIELD(t.priority, "high", "medium", "low"), o.sort_order ASC, o.id ASC'
        );
        $stmt->execute([':uid' => $userId, ':omonth' => $month]);
        return $stmt->fetchAll();
    }

    public function toggleOccurrence(int $userId, int $occurrenceId): array
    {
        $occ = $this->getOwnedOccurrence($userId, $occurrenceId);
        if ($occ['status'] === 'migrated') {
            Response::error('Migrated entries preserve history and cannot be toggled directly. Complete the active occurrence instead.', 422);
        }

        $taskId = (int)$occ['task_id'];
        $newStatus = $occ['status'] === 'completed' ? 'open' : 'completed';
        $completedAt = $newStatus === 'completed' ? Clock::utcNow() : null;

        $this->db->beginTransaction();
        try {
            $uTask = $this->db->prepare('UPDATE tasks SET status = :st, completed_at = :cat WHERE id = :tid AND user_id = :uid');
            $uTask->execute([':st' => $newStatus, ':cat' => $completedAt, ':tid' => $taskId, ':uid' => $userId]);

            // Sync all non-migrated occurrences of this task
            $uOcc = $this->db->prepare(
                'UPDATE task_occurrences SET status = :st, completed_at = :cat
                 WHERE task_id = :tid AND user_id = :uid AND status != "migrated"'
            );
            $uOcc->execute([':st' => $newStatus, ':cat' => $completedAt, ':tid' => $taskId, ':uid' => $userId]);

            $this->addHistory(
                $userId,
                $taskId,
                $newStatus === 'completed' ? 'completed' : 'reopened',
                $occ['occurrence_date'],
                null,
                $occ['occurrence_type'],
                null,
                $newStatus === 'completed' ? 'Task completed' : 'Task reopened'
            );

            $this->db->commit();
            return ['status' => $newStatus, 'completed_at' => $completedAt];
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    public function migrateOccurrence(int $userId, int $occurrenceId, string $toDate): array
    {
        if (!Validator::isValidDate($toDate)) {
            Response::error('Invalid destination date.', 422);
        }

        $occ = $this->getOwnedOccurrence($userId, $occurrenceId);
        if ($occ['status'] !== 'open') {
            Response::error('Only open tasks can be migrated.', 422);
        }
        if ($occ['occurrence_date'] === $toDate) {
            Response::error('Destination date must be different from the current date.', 422);
        }

        $taskId = (int)$occ['task_id'];

        $this->db->beginTransaction();
        try {
            $newOccId = $this->insertOccurrence($userId, $taskId, 'daily', $toDate, substr($toDate, 0, 7));

            $upd = $this->db->prepare(
                'UPDATE task_occurrences SET status = "migrated", migrated_to_occurrence_id = :newId
                 WHERE id = :oid AND user_id = :uid'
            );
            $upd->execute([':newId' => $newOccId, ':oid' => $occurrenceId, ':uid' => $userId]);

            $this->addHistory(
                $userId,
                $taskId,
                'migrated',
                $occ['occurrence_date'],
                $toDate,
                $occ['occurrence_type'],
                'daily',
                'Migrated to ' . $toDate
            );

            $this->db->commit();
            return ['new_occurrence_id' => $newOccId, 'to_date' => $toDate];
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    public function scheduleMonthlyTaskToDay(int $userId, int $taskId, string $toDate): array
    {
        if (!Validator::isValidDate($toDate)) {
            Response::error('Invalid target date.', 422);
        }

        $task = $this->getOwnedTask($userId, $taskId);

        // Avoid duplicate open occurrence on same day
        $chk = $this->db->prepare(
            'SELECT id FROM task_occurrences
             WHERE user_id = :uid AND task_id = :tid AND occurrence_date = :odate AND status = "open" LIMIT 1'
        );
        $chk->execute([':uid' => $userId, ':tid' => $taskId, ':odate' => $toDate]);
        if ($existing = $chk->fetch()) {
            return ['occurrence_id' => (int)$existing['id'], 'already_scheduled' => true];
        }

        $this->db->beginTransaction();
        try {
            $newOccId = $this->insertOccurrence($userId, $taskId, 'daily', $toDate, substr($toDate, 0, 7));
            if ($task['due_date'] === null) {
                $u = $this->db->prepare('UPDATE tasks SET due_date = :due WHERE id = :tid AND user_id = :uid');
                $u->execute([':due' => $toDate, ':tid' => $taskId, ':uid' => $userId]);
            }
            $this->addHistory($userId, $taskId, 'scheduled', null, $toDate, 'monthly', 'daily', 'Scheduled from monthly task list');
            $this->db->commit();
            return ['occurrence_id' => $newOccId, 'already_scheduled' => false];
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    public function updateTask(int $userId, int $taskId, array $input): array
    {
        $task = $this->getOwnedTask($userId, $taskId);
        $title = isset($input['title']) ? Validator::str($input['title'], 500) : $task['title'];
        if ($title === '') {
            Response::error('Task title cannot be empty.', 422);
        }

        $notes = array_key_exists('notes', $input) ? Validator::nullableStr($input['notes'], 5000) : $task['notes'];
        $priority = isset($input['priority']) && Validator::isValidEnum($input['priority'], ['high', 'medium', 'low'])
            ? $input['priority']
            : $task['priority'];

        $dueDate = $task['due_date'];
        if (array_key_exists('due_date', $input)) {
            $dueDate = !empty($input['due_date']) && Validator::isValidDate((string)$input['due_date'])
                ? (string)$input['due_date']
                : null;
        }

        $this->db->beginTransaction();
        try {
            $stmt = $this->db->prepare(
                'UPDATE tasks SET title = :title, notes = :notes, priority = :prio, due_date = :due
                 WHERE id = :tid AND user_id = :uid'
            );
            $stmt->execute([
                ':title' => $title,
                ':notes' => $notes,
                ':prio'  => $priority,
                ':due'   => $dueDate,
                ':tid'   => $taskId,
                ':uid'   => $userId,
            ]);

            // A monthly-list task that gains a due date and has never been put on a day
            // is placed on that day, exactly as if the date had been set at creation.
            if ($task['origin_type'] === 'monthly' && $dueDate !== null && $dueDate !== $task['due_date']) {
                $chk = $this->db->prepare(
                    'SELECT COUNT(*) FROM task_occurrences WHERE task_id = :tid AND user_id = :uid AND occurrence_type = "daily"'
                );
                $chk->execute([':tid' => $taskId, ':uid' => $userId]);
                if ((int)$chk->fetchColumn() === 0) {
                    $this->insertOccurrence($userId, $taskId, 'daily', $dueDate, substr($dueDate, 0, 7));
                    $this->addHistory($userId, $taskId, 'scheduled', null, $dueDate, 'monthly', 'daily', 'Scheduled via due date');
                }
            }

            $changes = [];
            if ($title !== $task['title']) $changes[] = 'title';
            if ($priority !== $task['priority']) $changes[] = 'priority';
            if ($dueDate !== $task['due_date']) $changes[] = 'due date';
            if ($notes !== $task['notes']) $changes[] = 'notes';
            $this->addHistory(
                $userId, $taskId, 'edited', null, null, null, null,
                $changes ? 'Edited ' . implode(', ', $changes) : 'Task updated'
            );

            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
        return $this->getTaskDetails($userId, $taskId);
    }

    public function getTaskDetails(int $userId, int $taskId): array
    {
        $task = $this->getOwnedTask($userId, $taskId);

        $occStmt = $this->db->prepare(
            'SELECT id, occurrence_type, occurrence_date, occurrence_month, status, migrated_to_occurrence_id, completed_at, created_at
             FROM task_occurrences WHERE task_id = :tid AND user_id = :uid ORDER BY id ASC'
        );
        $occStmt->execute([':tid' => $taskId, ':uid' => $userId]);

        $histStmt = $this->db->prepare(
            'SELECT id, event_type, from_date, to_date, from_section, to_section, note, created_at
             FROM task_history WHERE task_id = :tid AND user_id = :uid ORDER BY id ASC'
        );
        $histStmt->execute([':tid' => $taskId, ':uid' => $userId]);

        $task['occurrences'] = $occStmt->fetchAll();
        $task['history'] = $histStmt->fetchAll();
        return $task;
    }

    // --- RECURRENCE RULES ---

    public function listRecurrenceRules(int $userId): array
    {
        $stmt = $this->db->prepare(
            'SELECT * FROM recurrence_rules WHERE user_id = :uid AND deleted_at IS NULL ORDER BY status ASC, id DESC'
        );
        $stmt->execute([':uid' => $userId]);
        return $stmt->fetchAll();
    }

    public function createRecurrenceRule(int $userId, array $input): array
    {
        $title = Validator::str($input['title'] ?? '', 500);
        if ($title === '') {
            Response::error('Recurring task title is required.', 422);
        }
        $frequency = Validator::isValidEnum($input['frequency'] ?? '', ['daily', 'weekly', 'monthly', 'yearly', 'custom'])
            ? $input['frequency']
            : 'monthly';
        $priority = Validator::isValidEnum($input['priority'] ?? '', ['high', 'medium', 'low'])
            ? $input['priority']
            : 'medium';
        $interval = max(1, (int)($input['interval_value'] ?? 1));
        $startDate = !empty($input['start_date']) && Validator::isValidDate($input['start_date'])
            ? $input['start_date']
            : Clock::today();
        $endDate = !empty($input['end_date']) && Validator::isValidDate($input['end_date'])
            ? $input['end_date']
            : null;
        $notes = Validator::nullableStr($input['notes'] ?? null, 5000);
        $dayOfMonth = isset($input['day_of_month']) && (int)$input['day_of_month'] >= 1 && (int)$input['day_of_month'] <= 31
            ? (int)$input['day_of_month']
            : (int)date('j', strtotime($startDate));

        $stmt = $this->db->prepare(
            'INSERT INTO recurrence_rules (user_id, title, notes, priority, frequency, interval_value, day_of_month, start_date, end_date, status)
             VALUES (:uid, :title, :notes, :prio, :freq, :ival, :dom, :sdate, :edate, "active")'
        );
        $stmt->execute([
            ':uid'   => $userId,
            ':title' => $title,
            ':notes' => $notes,
            ':prio'  => $priority,
            ':freq'  => $frequency,
            ':ival'  => $interval,
            ':dom'   => $dayOfMonth,
            ':sdate' => $startDate,
            ':edate' => $endDate,
        ]);

        $ruleId = (int)$this->db->lastInsertId();
        $this->generateDueRecurringTasks($userId, Clock::today());

        $rStmt = $this->db->prepare('SELECT * FROM recurrence_rules WHERE id = :id AND user_id = :uid');
        $rStmt->execute([':id' => $ruleId, ':uid' => $userId]);
        return $rStmt->fetch();
    }

    /**
     * Edits apply to occurrences generated from now on. Tasks already generated
     * keep their own title/priority/notes, so history is never rewritten.
     */
    public function updateRecurrenceRule(int $userId, int $ruleId, array $input): array
    {
        $stmt = $this->db->prepare('SELECT * FROM recurrence_rules WHERE id = :id AND user_id = :uid AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([':id' => $ruleId, ':uid' => $userId]);
        $rule = $stmt->fetch();
        if (!$rule) {
            Response::error('Recurrence rule not found.', 404);
        }

        $title = isset($input['title']) ? Validator::str($input['title'], 500) : $rule['title'];
        if ($title === '') {
            Response::error('Recurring task title cannot be empty.', 422);
        }
        $notes = array_key_exists('notes', $input) ? Validator::nullableStr($input['notes'], 5000) : $rule['notes'];
        $priority = isset($input['priority']) && Validator::isValidEnum($input['priority'], ['high', 'medium', 'low'])
            ? $input['priority'] : $rule['priority'];
        $interval = isset($input['interval_value']) ? max(1, (int)$input['interval_value']) : (int)$rule['interval_value'];
        $frequency = isset($input['frequency']) && Validator::isValidEnum($input['frequency'], ['daily', 'weekly', 'monthly', 'yearly', 'custom'])
            ? $input['frequency'] : $rule['frequency'];
        $endDate = $rule['end_date'];
        if (array_key_exists('end_date', $input)) {
            $endDate = !empty($input['end_date']) && Validator::isValidDate((string)$input['end_date']) ? (string)$input['end_date'] : null;
        }

        $upd = $this->db->prepare(
            'UPDATE recurrence_rules SET title = :title, notes = :notes, priority = :prio,
                    interval_value = :ival, frequency = :freq, end_date = :edate
             WHERE id = :id AND user_id = :uid'
        );
        $upd->execute([
            ':title' => $title, ':notes' => $notes, ':prio' => $priority,
            ':ival' => $interval, ':freq' => $frequency, ':edate' => $endDate,
            ':id' => $ruleId, ':uid' => $userId,
        ]);

        $get = $this->db->prepare('SELECT * FROM recurrence_rules WHERE id = :id AND user_id = :uid');
        $get->execute([':id' => $ruleId, ':uid' => $userId]);
        return $get->fetch();
    }

    public function updateRecurrenceStatus(int $userId, int $ruleId, string $status): void
    {
        if (!Validator::isValidEnum($status, ['active', 'paused', 'stopped'])) {
            Response::error('Invalid recurrence status.', 422);
        }
        $stmt = $this->db->prepare('UPDATE recurrence_rules SET status = :st WHERE id = :id AND user_id = :uid AND deleted_at IS NULL');
        $stmt->execute([':st' => $status, ':id' => $ruleId, ':uid' => $userId]);
        // rowCount() is 0 when the status did not change, so check existence separately.
        $chk = $this->db->prepare('SELECT id FROM recurrence_rules WHERE id = :id AND user_id = :uid AND deleted_at IS NULL');
        $chk->execute([':id' => $ruleId, ':uid' => $userId]);
        if (!$chk->fetch()) {
            Response::error('Recurrence rule not found.', 404);
        }
    }

    public function generateDueRecurringTasks(int $userId, string $upToDate): void
    {
        $stmt = $this->db->prepare(
            'SELECT * FROM recurrence_rules WHERE user_id = :uid AND status = "active" AND deleted_at IS NULL AND start_date <= :upTo'
        );
        $stmt->execute([':uid' => $userId, ':upTo' => $upToDate]);
        $rules = $stmt->fetchAll();

        foreach ($rules as $rule) {
            $cursor = $rule['last_generated_date']
                ? $this->nextRecurrenceDate($rule['last_generated_date'], $rule)
                : $rule['start_date'];

            $safety = 0;
            $lastGen = $rule['last_generated_date'];

            while ($cursor !== null && $cursor <= $upToDate && $safety < 60) {
                $safety++;
                if ($rule['end_date'] !== null && $cursor > $rule['end_date']) {
                    break;
                }

                // Check if occurrence already exists for this rule + date
                $chk = $this->db->prepare(
                    'SELECT t.id FROM tasks t WHERE t.user_id = :uid AND t.recurrence_rule_id = :rid AND t.origin_date = :odate LIMIT 1'
                );
                $chk->execute([':uid' => $userId, ':rid' => $rule['id'], ':odate' => $cursor]);

                if (!$chk->fetch()) {
                    $this->db->beginTransaction();
                    try {
                        $ins = $this->db->prepare(
                            'INSERT INTO tasks (user_id, title, notes, priority, origin_type, origin_date, origin_month, due_date, recurrence_rule_id, status)
                             VALUES (:uid, :title, :notes, :prio, "recurring", :odate, :omonth, :due, :rid, "open")'
                        );
                        $ins->execute([
                            ':uid'    => $userId,
                            ':title'  => $rule['title'],
                            ':notes'  => $rule['notes'],
                            ':prio'   => $rule['priority'],
                            ':odate'  => $cursor,
                            ':omonth' => substr($cursor, 0, 7),
                            ':due'    => $cursor,
                            ':rid'    => $rule['id'],
                        ]);
                        $taskId = (int)$this->db->lastInsertId();
                        $this->insertOccurrence($userId, $taskId, 'daily', $cursor, substr($cursor, 0, 7));
                        $this->addHistory($userId, $taskId, 'created', null, $cursor, 'recurring', 'daily', 'Generated from recurring schedule');
                        $this->db->commit();
                    } catch (\Throwable $e) {
                        $this->db->rollBack();
                        throw $e;
                    }
                }

                $lastGen = $cursor;
                $cursor = $this->nextRecurrenceDate($cursor, $rule);
            }

            if ($lastGen !== $rule['last_generated_date']) {
                $upd = $this->db->prepare('UPDATE recurrence_rules SET last_generated_date = :lg WHERE id = :id');
                $upd->execute([':lg' => $lastGen, ':id' => $rule['id']]);
            }
        }
    }

    private function nextRecurrenceDate(string $currentDate, array $rule): ?string
    {
        $dt = new \DateTimeImmutable($currentDate);
        $interval = max(1, (int)$rule['interval_value']);
        switch ($rule['frequency']) {
            case 'daily':
            case 'custom':
                return $dt->modify("+{$interval} days")->format('Y-m-d');
            case 'weekly':
                return $dt->modify("+{$interval} weeks")->format('Y-m-d');
            case 'monthly':
                return $dt->modify("+{$interval} months")->format('Y-m-d');
            case 'yearly':
                return $dt->modify("+{$interval} years")->format('Y-m-d');
            default:
                return null;
        }
    }

    private function insertOccurrence(int $userId, int $taskId, string $type, ?string $date, ?string $month): int
    {
        $stmt = $this->db->prepare(
            'INSERT INTO task_occurrences (user_id, task_id, occurrence_type, occurrence_date, occurrence_month, status)
             VALUES (:uid, :tid, :type, :odate, :omonth, "open")'
        );
        $stmt->execute([
            ':uid'    => $userId,
            ':tid'    => $taskId,
            ':type'   => $type,
            ':odate'  => $date,
            ':omonth' => $month,
        ]);
        return (int)$this->db->lastInsertId();
    }

    private function addHistory(
        int $userId,
        int $taskId,
        string $eventType,
        ?string $fromDate,
        ?string $toDate,
        ?string $fromSection,
        ?string $toSection,
        ?string $note
    ): void {
        $stmt = $this->db->prepare(
            'INSERT INTO task_history (user_id, task_id, event_type, from_date, to_date, from_section, to_section, note)
             VALUES (:uid, :tid, :etype, :fdate, :tdate, :fsec, :tsec, :note)'
        );
        $stmt->execute([
            ':uid'   => $userId,
            ':tid'   => $taskId,
            ':etype' => $eventType,
            ':fdate' => $fromDate,
            ':tdate' => $toDate,
            ':fsec'  => $fromSection,
            ':tsec'  => $toSection,
            ':note'  => $note,
        ]);
    }

    private function getOwnedOccurrence(int $userId, int $occurrenceId): array
    {
        $stmt = $this->db->prepare('SELECT o.* FROM task_occurrences o INNER JOIN tasks t ON t.id = o.task_id
             WHERE o.id = :id AND o.user_id = :uid AND t.deleted_at IS NULL LIMIT 1');
        $stmt->execute([':id' => $occurrenceId, ':uid' => $userId]);
        $row = $stmt->fetch();
        if (!$row) {
            Response::error('Task occurrence not found.', 404);
        }
        return $row;
    }

    private function getOwnedTask(int $userId, int $taskId): array
    {
        $stmt = $this->db->prepare('SELECT * FROM tasks WHERE id = :id AND user_id = :uid AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([':id' => $taskId, ':uid' => $userId]);
        $row = $stmt->fetch();
        if (!$row) {
            Response::error('Task not found.', 404);
        }
        return $row;
    }
}

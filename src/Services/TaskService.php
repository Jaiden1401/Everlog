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
                'INSERT INTO tasks (user_id, title, notes, priority, origin_type, origin_date, origin_month, due_date, due_time, status)
                 VALUES (:uid, :title, :notes, :prio, :otype, :odate, :omonth, :due, :dtime, "open")'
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
                ':dtime'  => Validator::nullableTime($input['due_time'] ?? null),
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
                    t.title, t.notes, t.priority, t.origin_type, t.origin_date, t.origin_month, t.due_date, t.due_time,
                    t.recurrence_rule_id, t.status AS task_status, t.created_at,
                    (SELECT COUNT(*) FROM task_occurrences mo
                     WHERE mo.task_id = t.id AND mo.occurrence_type = "monthly" AND mo.status != "migrated") AS has_monthly
             FROM task_occurrences o
             INNER JOIN tasks t ON t.id = o.task_id
             WHERE o.user_id = :uid AND o.occurrence_date = :odate AND o.occurrence_type = "daily"
               AND t.deleted_at IS NULL
             ORDER BY t.due_time IS NULL, t.due_time ASC, FIELD(t.priority, "high", "medium", "low"), o.sort_order ASC, o.id ASC'
        );
        $stmt->execute([':uid' => $userId, ':odate' => $date]);
        return $stmt->fetchAll();
    }

    /**
     * Every task that is still open, wherever it lives: on a day's page or on a month's list.
     * A monthly task that already has an open day booked shows once, as that day.
     */
    public function getOpenTasks(int $userId): array
    {
        $stmt = $this->db->prepare(
            'SELECT o.id AS occurrence_id, o.task_id, o.occurrence_type, o.occurrence_date, o.occurrence_month,
                    o.status AS occurrence_status, o.completed_at AS occurrence_completed_at,
                    t.title, t.notes, t.priority, t.origin_type, t.origin_date, t.origin_month, t.due_date, t.due_time,
                    t.recurrence_rule_id, t.status AS task_status, t.created_at,
                    (SELECT COUNT(*) FROM task_occurrences mo
                     WHERE mo.task_id = t.id AND mo.occurrence_type = "monthly" AND mo.status != "migrated") AS has_monthly
             FROM task_occurrences o
             INNER JOIN tasks t ON t.id = o.task_id
             WHERE o.user_id = :uid AND o.status = "open" AND t.status = "open" AND t.deleted_at IS NULL
               AND (o.occurrence_type = "daily"
                    OR NOT EXISTS (SELECT 1 FROM task_occurrences d
                                   WHERE d.task_id = t.id AND d.occurrence_type = "daily" AND d.status = "open"))
             ORDER BY COALESCE(o.occurrence_date, CONCAT(o.occurrence_month, "-01")) ASC,
                      FIELD(t.priority, "high", "medium", "low"), o.id ASC
             LIMIT 600'
        );
        $stmt->execute([':uid' => $userId]);
        return $stmt->fetchAll();
    }

    /** How many open tasks are behind you: earlier days, or earlier months' lists. */
    public function countOverdue(int $userId): int
    {
        $stmt = $this->db->prepare(
            'SELECT COUNT(DISTINCT t.id) FROM task_occurrences o
             INNER JOIN tasks t ON t.id = o.task_id
             WHERE o.user_id = :uid AND o.status = "open" AND t.status = "open" AND t.deleted_at IS NULL
               AND ((o.occurrence_type = "daily" AND o.occurrence_date < :today)
                    OR (o.occurrence_type = "monthly" AND o.occurrence_month < :month
                        AND NOT EXISTS (SELECT 1 FROM task_occurrences d
                                        WHERE d.task_id = t.id AND d.occurrence_type = "daily" AND d.status = "open")))'
        );
        $stmt->execute([':uid' => $userId, ':today' => Clock::today(), ':month' => Clock::month()]);
        return (int)$stmt->fetchColumn();
    }

    public function getMonthlyTasks(int $userId, string $month): array
    {
        if (!Validator::isValidMonth($month)) {
            Response::error('Invalid month.', 422);
        }

        // Recurring tasks that live on the monthly list appear when their month is opened.
        $this->generateMonthlyListTasks($userId, $month);

        $stmt = $this->db->prepare(
            'SELECT o.id AS occurrence_id, o.task_id, o.occurrence_type, o.occurrence_month,
                    o.status AS occurrence_status, o.completed_at AS occurrence_completed_at,
                    t.title, t.notes, t.priority, t.origin_type, t.origin_date, t.origin_month, t.due_date, t.due_time,
                    t.recurrence_rule_id, t.status AS task_status, t.created_at,
                    (SELECT MIN(d.occurrence_date) FROM task_occurrences d
                     WHERE d.task_id = t.id AND d.occurrence_type = "daily" AND d.status = "open") AS scheduled_date,
                    (SELECT d3.id FROM task_occurrences d3
                     WHERE d3.task_id = t.id AND d3.occurrence_type = "daily" AND d3.status = "open"
                     ORDER BY d3.occurrence_date ASC, d3.id ASC LIMIT 1) AS scheduled_occ_id,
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
        // Tapping a cancelled task's bullet brings it back; otherwise toggle done.
        $newStatus = in_array($occ['status'], ['completed', 'cancelled'], true) ? 'open' : 'completed';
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

    /**
     * Cancel a task (no longer needed, but kept and struck through) or reinstate it.
     * Every live copy of the task follows, so it disappears from "open" lists everywhere.
     */
    public function setCancelled(int $userId, int $occurrenceId, bool $cancel): array
    {
        $occ = $this->getOwnedOccurrence($userId, $occurrenceId);
        if ($occ['status'] === 'migrated') {
            Response::error('This entry was migrated. Cancel the active copy instead.', 422);
        }
        $taskId = (int)$occ['task_id'];
        if ($cancel && $occ['status'] === 'completed') {
            Response::error('A completed task cannot be cancelled. Reopen it first.', 422);
        }

        $this->db->beginTransaction();
        try {
            $uTask = $this->db->prepare('UPDATE tasks SET status = :st, completed_at = NULL WHERE id = :tid AND user_id = :uid');
            $uTask->execute([':st' => $cancel ? 'cancelled' : 'open', ':tid' => $taskId, ':uid' => $userId]);

            $uOcc = $this->db->prepare(
                'UPDATE task_occurrences SET status = :to, completed_at = NULL
                 WHERE task_id = :tid AND user_id = :uid AND status = :from'
            );
            $uOcc->execute([':to' => $cancel ? 'cancelled' : 'open', ':from' => $cancel ? 'open' : 'cancelled', ':tid' => $taskId, ':uid' => $userId]);

            $this->addHistory($userId, $taskId, 'edited', $occ['occurrence_date'], null, $occ['occurrence_type'], null,
                $cancel ? 'Cancelled' : 'Reinstated');

            $this->db->commit();
            return ['status' => $cancel ? 'cancelled' : 'open'];
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    /**
     * Migrates an open entry either to another day or to another month's task list.
     * Months beyond the current one are what the Future Log shows as planned tasks.
     * The original entry is kept (marked migrated) and linked to the new one.
     */
    public function migrateOccurrence(int $userId, int $occurrenceId, ?string $toDate, ?string $toMonth = null): array
    {
        $toDate = ($toDate === null || $toDate === '') ? null : $toDate;
        $toMonth = ($toMonth === null || $toMonth === '') ? null : $toMonth;
        if ($toDate === null && $toMonth === null) {
            Response::error('Choose a day or a month to migrate to.', 422);
        }
        if ($toDate !== null && !Validator::isValidDate($toDate)) {
            Response::error('Invalid destination date.', 422);
        }
        if ($toMonth !== null && !Validator::isValidMonth($toMonth)) {
            Response::error('Invalid destination month.', 422);
        }

        $occ = $this->getOwnedOccurrence($userId, $occurrenceId);
        if ($occ['status'] !== 'open') {
            Response::error('Only open tasks can be migrated.', 422);
        }
        $taskId = (int)$occ['task_id'];
        $fromMonth = $occ['occurrence_month'] ?: substr((string)$occ['occurrence_date'], 0, 7);

        if ($toMonth !== null) {
            if ($occ['occurrence_type'] === 'monthly' && $toMonth === $fromMonth) {
                Response::error('The task is already on that month\'s list.', 422);
            }
            $destType = 'monthly';
            $destDate = null;
            $destMonth = $toMonth;
            $historyTo = $toMonth . '-01';
            $note = 'Migrated to ' . $toMonth;
        } else {
            if ($occ['occurrence_date'] === $toDate) {
                Response::error('Destination date must be different from the current date.', 422);
            }
            $destType = 'daily';
            $destDate = $toDate;
            $destMonth = substr($toDate, 0, 7);
            $historyTo = $toDate;
            $note = 'Migrated to ' . $toDate;
        }

        $this->db->beginTransaction();
        try {
            // Reuse an open entry that is already at the destination instead of duplicating it.
            $existing = $this->db->prepare(
                'SELECT id FROM task_occurrences
                 WHERE user_id = :uid AND task_id = :tid AND occurrence_type = :ty AND status = "open" AND id <> :oid
                   AND ((:ty2 = "monthly" AND occurrence_month = :dm) OR (:ty3 = "daily" AND occurrence_date = :dd))
                 LIMIT 1'
            );
            $existing->execute([
                ':uid' => $userId, ':tid' => $taskId, ':ty' => $destType, ':oid' => $occurrenceId,
                ':ty2' => $destType, ':dm' => $destMonth, ':ty3' => $destType, ':dd' => $destDate,
            ]);
            $found = $existing->fetchColumn();
            $newOccId = $found ? (int)$found : $this->insertOccurrence($userId, $taskId, $destType, $destDate, $destMonth);

            $upd = $this->db->prepare(
                'UPDATE task_occurrences SET status = "migrated", migrated_to_occurrence_id = :newId
                 WHERE id = :oid AND user_id = :uid'
            );
            $upd->execute([':newId' => $newOccId, ':oid' => $occurrenceId, ':uid' => $userId]);

            $this->addHistory(
                $userId, $taskId, 'migrated',
                $occ['occurrence_date'] ?: ($fromMonth ? $fromMonth . '-01' : null),
                $historyTo, $occ['occurrence_type'], $destType, $note
            );

            $this->db->commit();
            return ['new_occurrence_id' => $newOccId, 'to_date' => $toDate, 'to_month' => $toMonth];
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    /**
     * Take a monthly-list task off a day it was scheduled on by mistake.
     * The day's copy is removed; the task stays on its month's list.
     */
    public function unscheduleFromDay(int $userId, int $occurrenceId): array
    {
        $occ = $this->getOwnedOccurrence($userId, $occurrenceId);
        if ($occ['occurrence_type'] !== 'daily') {
            Response::error('Only a task booked on a day can be taken off it.', 422);
        }
        if ($occ['status'] === 'migrated') {
            Response::error('That day keeps the history of a migrated task.', 422);
        }
        $taskId = (int)$occ['task_id'];

        $m = $this->db->prepare(
            'SELECT id FROM task_occurrences
             WHERE task_id = :tid AND user_id = :uid AND occurrence_type = "monthly" AND status != "migrated" LIMIT 1'
        );
        $m->execute([':tid' => $taskId, ':uid' => $userId]);
        if (!$m->fetch()) {
            Response::error('This task is not on a monthly list, so it cannot be unlinked from its day.', 422);
        }

        $this->db->beginTransaction();
        try {
            $d = $this->db->prepare('DELETE FROM task_occurrences WHERE id = :id AND user_id = :uid');
            $d->execute([':id' => $occurrenceId, ':uid' => $userId]);

            // The due date was only set by scheduling; clear it if it still points at this day.
            $u = $this->db->prepare(
                'UPDATE tasks SET due_date = NULL WHERE id = :tid AND user_id = :uid AND due_date = :dd'
            );
            $u->execute([':tid' => $taskId, ':uid' => $userId, ':dd' => $occ['occurrence_date']]);

            $this->addHistory($userId, $taskId, 'scheduled', $occ['occurrence_date'], null, 'daily', 'monthly', 'Taken off the day, back on the monthly list');
            $this->db->commit();
            return ['task_id' => $taskId];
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

        $dueTime = array_key_exists('due_time', $input) ? Validator::nullableTime($input['due_time']) : $task['due_time'];

        $this->db->beginTransaction();
        try {
            $stmt = $this->db->prepare(
                'UPDATE tasks SET title = :title, notes = :notes, priority = :prio, due_date = :due, due_time = :dtime
                 WHERE id = :tid AND user_id = :uid'
            );
            $stmt->execute([
                ':title' => $title,
                ':notes' => $notes,
                ':prio'  => $priority,
                ':due'   => $dueDate,
                ':dtime' => $dueTime,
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
            if ($dueTime !== $task['due_time']) $changes[] = 'time';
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
        $task['recurrence'] = null;
        if (!empty($task['recurrence_rule_id'])) {
            $rStmt = $this->db->prepare('SELECT * FROM recurrence_rules WHERE id = :rid AND user_id = :uid AND deleted_at IS NULL');
            $rStmt->execute([':rid' => (int)$task['recurrence_rule_id'], ':uid' => $userId]);
            $task['recurrence'] = $rStmt->fetch() ?: null;
        }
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
        $target = Validator::isValidEnum($input['target'] ?? '', ['daily_page', 'monthly_list'])
            ? $input['target'] : 'daily_page';
        $domGiven = isset($input['day_of_month']) && (int)$input['day_of_month'] >= 1 && (int)$input['day_of_month'] <= 31;
        if ($target === 'monthly_list') {
            // On the monthly list the day is an optional due day; without it the task has no due date.
            $dayOfMonth = $domGiven ? (int)$input['day_of_month'] : null;
        } else {
            $dayOfMonth = $domGiven ? (int)$input['day_of_month'] : (int)date('j', strtotime($startDate));
        }

        $stmt = $this->db->prepare(
            'INSERT INTO recurrence_rules (user_id, title, notes, priority, frequency, interval_value, day_of_month, target, start_date, end_date, status)
             VALUES (:uid, :title, :notes, :prio, :freq, :ival, :dom, :target, :sdate, :edate, "active")'
        );
        $stmt->execute([
            ':target' => $target,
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
        if ($target === 'monthly_list') {
            $this->generateMonthlyListTasks($userId, Clock::month());
        } else {
            $this->generateDueRecurringTasks($userId, Clock::today());
        }

        $rStmt = $this->db->prepare('SELECT * FROM recurrence_rules WHERE id = :id AND user_id = :uid');
        $rStmt->execute([':id' => $ruleId, ':uid' => $userId]);
        return $rStmt->fetch();
    }

    /**
     * Turns a task on the monthly list into a recurring one: it reappears on every
     * (or every Nth) month's list, as a separate task each time. Months already
     * completed are never touched.
     */
    public function makeTaskRecurring(int $userId, int $taskId, array $input): array
    {
        $task = $this->getOwnedTask($userId, $taskId);
        if ($task['origin_type'] !== 'monthly' || empty($task['origin_month'])) {
            Response::error('Only tasks on a monthly list can be made recurring.', 422);
        }

        $frequency = Validator::isValidEnum($input['frequency'] ?? '', ['monthly', 'yearly']) ? $input['frequency'] : 'monthly';
        $interval = max(1, min(60, (int)($input['interval_value'] ?? 1)));
        $dueDay = isset($input['due_day']) && (int)$input['due_day'] >= 1 && (int)$input['due_day'] <= 31
            ? (int)$input['due_day'] : null;

        $this->db->beginTransaction();
        try {
            if (!empty($task['recurrence_rule_id'])) {
                $upd = $this->db->prepare(
                    'UPDATE recurrence_rules SET frequency = :f, interval_value = :i, day_of_month = :d, status = "active"
                     WHERE id = :rid AND user_id = :uid AND deleted_at IS NULL'
                );
                $upd->execute([':f' => $frequency, ':i' => $interval, ':d' => $dueDay, ':rid' => (int)$task['recurrence_rule_id'], ':uid' => $userId]);
                $ruleId = (int)$task['recurrence_rule_id'];
            } else {
                $ins = $this->db->prepare(
                    'INSERT INTO recurrence_rules (user_id, title, notes, priority, frequency, interval_value, day_of_month, target, start_date, status)
                     VALUES (:uid, :title, :notes, :prio, :f, :i, :d, "monthly_list", :sd, "active")'
                );
                $ins->execute([
                    ':uid' => $userId, ':title' => $task['title'], ':notes' => $task['notes'], ':prio' => $task['priority'],
                    ':f' => $frequency, ':i' => $interval, ':d' => $dueDay, ':sd' => $task['origin_month'] . '-01',
                ]);
                $ruleId = (int)$this->db->lastInsertId();
                // Link this task so its own month is not generated a second time.
                $link = $this->db->prepare('UPDATE tasks SET recurrence_rule_id = :rid WHERE id = :tid AND user_id = :uid');
                $link->execute([':rid' => $ruleId, ':tid' => $taskId, ':uid' => $userId]);
            }
            $this->addHistory($userId, $taskId, 'edited', null, null, null, null, 'Set to repeat ' . $frequency);
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
        return $this->getTaskDetails($userId, $taskId);
    }

    /**
     * Creates the monthly-list task for each active rule whose turn falls in $month.
     * Only a few months ahead are generated so browsing far into the future adds nothing.
     */
    public function generateMonthlyListTasks(int $userId, string $month): void
    {
        $cap = date('Y-m', strtotime(Clock::month() . '-01 +2 months'));
        if ($month > $cap) {
            return;
        }
        $monthStart = $month . '-01';
        $daysInMonth = (int)date('t', strtotime($monthStart));

        $stmt = $this->db->prepare(
            'SELECT * FROM recurrence_rules
             WHERE user_id = :uid AND status = "active" AND deleted_at IS NULL
               AND target = "monthly_list" AND start_date <= :mend'
        );
        $stmt->execute([':uid' => $userId, ':mend' => date('Y-m-t', strtotime($monthStart))]);

        foreach ($stmt->fetchAll() as $rule) {
            $startMonth = substr($rule['start_date'], 0, 7);
            if ($month < $startMonth) continue;
            if ($rule['end_date'] !== null && substr($rule['end_date'], 0, 7) < $month) continue;

            [$sy, $sm] = array_map('intval', explode('-', $startMonth));
            [$cy, $cm] = array_map('intval', explode('-', $month));
            $diff = ($cy - $sy) * 12 + ($cm - $sm);
            $interval = max(1, (int)$rule['interval_value']);
            $step = $rule['frequency'] === 'yearly' ? 12 * $interval : $interval;
            if ($diff % $step !== 0) continue;

            // Includes deleted tasks on purpose: a month you deleted is not brought back.
            $chk = $this->db->prepare(
                'SELECT id FROM tasks WHERE user_id = :uid AND recurrence_rule_id = :rid
                   AND origin_type = "monthly" AND origin_month = :m LIMIT 1'
            );
            $chk->execute([':uid' => $userId, ':rid' => $rule['id'], ':m' => $month]);
            if ($chk->fetch()) continue;

            $due = null;
            if ($rule['day_of_month'] !== null) {
                $due = sprintf('%s-%02d', $month, min((int)$rule['day_of_month'], $daysInMonth));
            }

            $this->db->beginTransaction();
            try {
                $ins = $this->db->prepare(
                    'INSERT INTO tasks (user_id, title, notes, priority, origin_type, origin_date, origin_month, due_date, recurrence_rule_id, status)
                     VALUES (:uid, :title, :notes, :prio, "monthly", NULL, :omonth, :due, :rid, "open")'
                );
                $ins->execute([
                    ':uid' => $userId, ':title' => $rule['title'], ':notes' => $rule['notes'], ':prio' => $rule['priority'],
                    ':omonth' => $month, ':due' => $due, ':rid' => $rule['id'],
                ]);
                $taskId = (int)$this->db->lastInsertId();
                $this->addHistory($userId, $taskId, 'created', null, null, 'recurring', 'monthly', 'Generated from recurring schedule');
                $this->insertOccurrence($userId, $taskId, 'monthly', null, $month);
                if ($due !== null) {
                    $this->insertOccurrence($userId, $taskId, 'daily', $due, $month);
                    $this->addHistory($userId, $taskId, 'scheduled', null, $due, 'monthly', 'daily', 'Scheduled via due date');
                }
                $this->db->commit();
            } catch (\Throwable $e) {
                $this->db->rollBack();
                throw $e;
            }
        }
    }

    /** Open monthly-list tasks planned for months after the current one (the Future Log's task section). */
    public function getPlannedMonthlyTasks(int $userId, int $year): array
    {
        $this->generateMonthlyListTasks($userId, Clock::month());
        $stmt = $this->db->prepare(
            'SELECT o.id AS occurrence_id, o.task_id, o.occurrence_type, o.occurrence_month,
                    o.status AS occurrence_status, o.completed_at AS occurrence_completed_at,
                    t.title, t.notes, t.priority, t.origin_type, t.origin_date, t.origin_month, t.due_date, t.due_time,
                    t.recurrence_rule_id, t.status AS task_status, t.created_at
             FROM task_occurrences o
             INNER JOIN tasks t ON t.id = o.task_id
             WHERE o.user_id = :uid AND o.occurrence_type = "monthly" AND t.deleted_at IS NULL
               AND LEFT(o.occurrence_month, 4) = :yr AND o.occurrence_month > :cur AND o.status <> "migrated"
             ORDER BY o.occurrence_month ASC, FIELD(t.priority, "high", "medium", "low"), o.id ASC'
        );
        $stmt->execute([':uid' => $userId, ':yr' => (string)$year, ':cur' => Clock::month()]);
        return $stmt->fetchAll();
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

        $dayOfMonth = $rule['day_of_month'];
        if (array_key_exists('day_of_month', $input)) {
            $d = (int)$input['day_of_month'];
            $dayOfMonth = ($d >= 1 && $d <= 31) ? $d : ($rule['target'] === 'monthly_list' ? null : $rule['day_of_month']);
        }

        $upd = $this->db->prepare(
            'UPDATE recurrence_rules SET title = :title, notes = :notes, priority = :prio,
                    interval_value = :ival, frequency = :freq, end_date = :edate, day_of_month = :dom
             WHERE id = :id AND user_id = :uid'
        );
        $upd->execute([
            ':dom' => $dayOfMonth,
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
            'SELECT * FROM recurrence_rules WHERE user_id = :uid AND status = "active" AND deleted_at IS NULL AND target = "daily_page" AND start_date <= :upTo'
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

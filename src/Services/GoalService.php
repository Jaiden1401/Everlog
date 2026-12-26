<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Clock;
use Everlog\Core\Database;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use PDO;

class GoalService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    public function listGoals(int $userId, ?string $goalType = null, ?int $year = null, ?string $month = null): array
    {
        $sql = 'SELECT * FROM goals WHERE user_id = :uid AND deleted_at IS NULL';
        $params = [':uid' => $userId];

        if ($goalType !== null && Validator::isValidEnum($goalType, ['long_term', 'annual', 'monthly'])) {
            $sql .= ' AND goal_type = :gtype';
            $params[':gtype'] = $goalType;
        }
        if ($year !== null && $year > 1900) {
            $sql .= ' AND target_year = :yr';
            $params[':yr'] = $year;
        }
        if ($month !== null && Validator::isValidMonth($month)) {
            $sql .= ' AND target_month = :mo';
            $params[':mo'] = $month;
        }

        $sql .= ' ORDER BY FIELD(status, "in_progress", "not_started", "paused", "completed", "abandoned"), id DESC';
        $stmt = $this->db->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    }

    public function getGoalDetails(int $userId, int $goalId): array
    {
        $goal = $this->getOwnedGoal($userId, $goalId);

        $mStmt = $this->db->prepare(
            'SELECT * FROM goal_milestones WHERE goal_id = :gid AND user_id = :uid AND deleted_at IS NULL ORDER BY sort_order ASC, id ASC'
        );
        $mStmt->execute([':gid' => $goalId, ':uid' => $userId]);

        $uStmt = $this->db->prepare(
            'SELECT * FROM goal_updates WHERE goal_id = :gid AND user_id = :uid ORDER BY created_at DESC, id DESC'
        );
        $uStmt->execute([':gid' => $goalId, ':uid' => $userId]);

        $goal['milestones'] = $mStmt->fetchAll();
        $goal['updates'] = $uStmt->fetchAll();
        return $goal;
    }

    public function createGoal(int $userId, array $input): array
    {
        $title = Validator::str($input['title'] ?? '', 255);
        if ($title === '') {
            Response::error('Goal title is required.', 422);
        }

        $goalType = Validator::isValidEnum($input['goal_type'] ?? '', ['long_term', 'annual', 'monthly'])
            ? $input['goal_type']
            : 'annual';
        $description = Validator::nullableStr($input['description'] ?? null, 5000);
        $targetYear = isset($input['target_year']) && (int)$input['target_year'] > 1900 ? (int)$input['target_year'] : null;
        $targetMonth = !empty($input['target_month']) && Validator::isValidMonth($input['target_month']) ? $input['target_month'] : null;
        $targetDate = !empty($input['target_date']) && Validator::isValidDate($input['target_date']) ? $input['target_date'] : null;
        $targetTimeframe = Validator::nullableStr($input['target_timeframe'] ?? null, 100);
        $parentGoalId = Validator::positiveInt($input['parent_goal_id'] ?? null);

        if ($goalType === 'annual' && $targetYear === null) {
            $targetYear = Clock::year();
        }
        if ($goalType === 'monthly' && $targetMonth === null) {
            $targetMonth = Clock::month();
        }

        $this->db->beginTransaction();
        try {
            $stmt = $this->db->prepare(
                'INSERT INTO goals (user_id, goal_type, target_year, target_month, parent_goal_id, title, description, target_date, target_timeframe, status, progress_pct)
                 VALUES (:uid, :gtype, :yr, :mo, :pid, :title, :desc, :tdate, :tf, "not_started", 0)'
            );
            $stmt->execute([
                ':uid'   => $userId,
                ':gtype' => $goalType,
                ':yr'    => $targetYear,
                ':mo'    => $targetMonth,
                ':pid'   => $parentGoalId,
                ':title' => $title,
                ':desc'  => $description,
                ':tdate' => $targetDate,
                ':tf'    => $targetTimeframe,
            ]);
            $goalId = (int)$this->db->lastInsertId();

            $this->addUpdate($userId, $goalId, 'created', null, 'not_started', 0, 'Goal created');
            $this->db->commit();
            return $this->getGoalDetails($userId, $goalId);
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    public function updateGoal(int $userId, int $goalId, array $input): array
    {
        $goal = $this->getOwnedGoal($userId, $goalId);

        $title = isset($input['title']) ? Validator::str($input['title'], 255) : $goal['title'];
        if ($title === '') {
            Response::error('Goal title cannot be empty.', 422);
        }
        $description = array_key_exists('description', $input) ? Validator::nullableStr($input['description'], 5000) : $goal['description'];
        $status = isset($input['status']) && Validator::isValidEnum($input['status'], ['not_started', 'in_progress', 'paused', 'completed', 'abandoned'])
            ? $input['status']
            : $goal['status'];
        $targetYear = $goal['target_year'];
        if (array_key_exists('target_year', $input)) {
            $targetYear = isset($input['target_year']) && (int)$input['target_year'] > 1900 ? (int)$input['target_year'] : null;
        }
        $targetMonth = $goal['target_month'];
        if (array_key_exists('target_month', $input)) {
            $targetMonth = !empty($input['target_month']) && Validator::isValidMonth((string)$input['target_month']) ? (string)$input['target_month'] : null;
        }
        $targetDate = $goal['target_date'];
        if (array_key_exists('target_date', $input)) {
            $targetDate = !empty($input['target_date']) && Validator::isValidDate((string)$input['target_date']) ? (string)$input['target_date'] : null;
        }
        $targetTimeframe = array_key_exists('target_timeframe', $input)
            ? Validator::nullableStr($input['target_timeframe'], 100)
            : $goal['target_timeframe'];
        if ($goal['goal_type'] === 'annual' && $targetYear === null) {
            $targetYear = (int)$goal['target_year'] ?: Clock::year();
        }
        if ($goal['goal_type'] === 'monthly' && $targetMonth === null) {
            $targetMonth = $goal['target_month'] ?: Clock::month();
        }
        $progress = isset($input['progress_pct']) ? max(0, min(100, (int)$input['progress_pct'])) : (int)$goal['progress_pct'];
        if ($status === 'completed') {
            $progress = 100;
        }

        $completedAt = $goal['completed_at'];
        if ($status === 'completed' && $goal['status'] !== 'completed') {
            $completedAt = gmdate('Y-m-d H:i:s');
        } elseif ($status !== 'completed') {
            $completedAt = null;
        }

        $note = Validator::nullableStr($input['update_note'] ?? null, 2000);

        $this->db->beginTransaction();
        try {
            $upd = $this->db->prepare(
                'UPDATE goals SET title = :title, description = :desc, status = :st, progress_pct = :pct, completed_at = :cat,
                        target_year = :tyear, target_month = :tmonth, target_date = :tdate, target_timeframe = :ttf
                 WHERE id = :id AND user_id = :uid'
            );
            $upd->execute([
                ':tyear'  => $targetYear,
                ':tmonth' => $targetMonth,
                ':tdate'  => $targetDate,
                ':ttf'    => $targetTimeframe,
                ':title' => $title,
                ':desc'  => $description,
                ':st'    => $status,
                ':pct'   => $progress,
                ':cat'   => $completedAt,
                ':id'    => $goalId,
                ':uid'   => $userId,
            ]);

            if ($status !== $goal['status']) {
                $this->addUpdate($userId, $goalId, 'status_change', $goal['status'], $status, $progress, $note ?: "Status changed to {$status}");
            } elseif ($progress !== (int)$goal['progress_pct'] || $note !== null) {
                $this->addUpdate($userId, $goalId, 'progress', $goal['status'], $status, $progress, $note ?: "Progress updated to {$progress}%");
            } elseif ($title !== $goal['title'] || $description !== $goal['description']
                || $targetYear != $goal['target_year'] || $targetMonth !== $goal['target_month']
                || $targetDate !== $goal['target_date'] || $targetTimeframe !== $goal['target_timeframe']) {
                // Edits are recorded too, so the goal's story is never silently rewritten.
                $this->addUpdate($userId, $goalId, 'note', $goal['status'], $status, null, 'Goal details edited (was: ' . $goal['title'] . ')');
            }

            $this->db->commit();
            return $this->getGoalDetails($userId, $goalId);
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    public function addMilestone(int $userId, int $goalId, string $title): array
    {
        $this->getOwnedGoal($userId, $goalId);
        $cleanTitle = Validator::str($title, 255);
        if ($cleanTitle === '') {
            Response::error('Milestone title is required.', 422);
        }

        $stmt = $this->db->prepare(
            'INSERT INTO goal_milestones (user_id, goal_id, title) VALUES (:uid, :gid, :title)'
        );
        $stmt->execute([':uid' => $userId, ':gid' => $goalId, ':title' => $cleanTitle]);
        $this->addUpdate($userId, $goalId, 'milestone', null, null, null, 'Added milestone: ' . $cleanTitle);

        return $this->getGoalDetails($userId, $goalId);
    }

    public function updateMilestone(int $userId, int $milestoneId, string $title): array
    {
        $stmt = $this->db->prepare('SELECT * FROM goal_milestones WHERE id = :id AND user_id = :uid AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([':id' => $milestoneId, ':uid' => $userId]);
        $m = $stmt->fetch();
        if (!$m) {
            Response::error('Milestone not found.', 404);
        }
        $clean = Validator::str($title, 255);
        if ($clean === '') {
            Response::error('Milestone title is required.', 422);
        }
        $upd = $this->db->prepare('UPDATE goal_milestones SET title = :t WHERE id = :id AND user_id = :uid');
        $upd->execute([':t' => $clean, ':id' => $milestoneId, ':uid' => $userId]);
        return $this->getGoalDetails($userId, (int)$m['goal_id']);
    }

    public function toggleMilestone(int $userId, int $milestoneId): array
    {
        $stmt = $this->db->prepare('SELECT * FROM goal_milestones WHERE id = :id AND user_id = :uid AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([':id' => $milestoneId, ':uid' => $userId]);
        $m = $stmt->fetch();
        if (!$m) {
            Response::error('Milestone not found.', 404);
        }

        $next = $m['is_completed'] ? 0 : 1;
        $cat = $next ? gmdate('Y-m-d H:i:s') : null;
        $upd = $this->db->prepare('UPDATE goal_milestones SET is_completed = :c, completed_at = :cat WHERE id = :id AND user_id = :uid');
        $upd->execute([':c' => $next, ':cat' => $cat, ':id' => $milestoneId, ':uid' => $userId]);

        $this->addUpdate($userId, (int)$m['goal_id'], 'milestone', null, null, null, ($next ? 'Completed' : 'Reopened') . ' milestone: ' . $m['title']);
        return $this->getGoalDetails($userId, (int)$m['goal_id']);
    }

    private function addUpdate(
        int $userId,
        int $goalId,
        string $type,
        ?string $prevStatus,
        ?string $newStatus,
        ?int $progressPct,
        ?string $note
    ): void {
        $stmt = $this->db->prepare(
            'INSERT INTO goal_updates (user_id, goal_id, update_type, previous_status, new_status, progress_pct, note)
             VALUES (:uid, :gid, :utype, :prev, :next, :pct, :note)'
        );
        $stmt->execute([
            ':uid'   => $userId,
            ':gid'   => $goalId,
            ':utype' => $type,
            ':prev'  => $prevStatus,
            ':next'  => $newStatus,
            ':pct'   => $progressPct,
            ':note'  => $note,
        ]);
    }

    private function getOwnedGoal(int $userId, int $goalId): array
    {
        $stmt = $this->db->prepare('SELECT * FROM goals WHERE id = :id AND user_id = :uid AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([':id' => $goalId, ':uid' => $userId]);
        $row = $stmt->fetch();
        if (!$row) {
            Response::error('Goal not found.', 404);
        }
        return $row;
    }
}

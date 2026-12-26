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
        return $this->decorate($userId, $stmt->fetchAll(), false);
    }

    /**
     * Goals that belong on a month page: monthly goals set for that month, plus any
     * goal (usually an annual one) the user has assigned to it.
     */
    public function goalsForMonth(int $userId, string $month): array
    {
        if (!Validator::isValidMonth($month)) {
            return [];
        }
        $stmt = $this->db->prepare(
            'SELECT g.* FROM goals g
             WHERE g.user_id = :uid AND g.deleted_at IS NULL
               AND (g.target_month = :m1
                    OR g.id IN (SELECT gm.goal_id FROM goal_months gm WHERE gm.user_id = :uid2 AND gm.month_key = :m2))
             ORDER BY FIELD(g.status, "in_progress", "not_started", "paused", "completed", "abandoned"), g.id DESC'
        );
        $stmt->execute([':uid' => $userId, ':uid2' => $userId, ':m1' => $month, ':m2' => $month]);
        return $this->decorate($userId, $stmt->fetchAll(), false);
    }

    /** Adds `months`, and for habit-linked goals the progress worked out from the habit. */
    private function decorate(int $userId, array $goals, bool $withTrend): array
    {
        if (!$goals) {
            return [];
        }
        $ids = array_map(static fn($g) => (int)$g['id'], $goals);
        $in = implode(',', array_fill(0, count($ids), '?'));
        $stmt = $this->db->prepare("SELECT goal_id, month_key FROM goal_months WHERE user_id = ? AND goal_id IN ($in) ORDER BY month_key");
        $stmt->execute(array_merge([$userId], $ids));
        $byGoal = [];
        foreach ($stmt->fetchAll() as $row) {
            $byGoal[(int)$row['goal_id']][] = $row['month_key'];
        }

        // Milestone tallies: when a goal has milestones (and no habit drives it), they set the progress.
        $mst = $this->db->prepare(
            "SELECT goal_id, COUNT(*) AS total, SUM(is_completed = 1) AS done
             FROM goal_milestones WHERE user_id = ? AND deleted_at IS NULL AND goal_id IN ($in) GROUP BY goal_id"
        );
        $mst->execute(array_merge([$userId], $ids));
        $msByGoal = [];
        foreach ($mst->fetchAll() as $row) {
            $msByGoal[(int)$row['goal_id']] = ['total' => (int)$row['total'], 'done' => (int)$row['done']];
        }

        $calc = new HabitProgress();
        foreach ($goals as &$g) {
            $g['months'] = $byGoal[(int)$g['id']] ?? [];
            $g['milestone_progress'] = $msByGoal[(int)$g['id']] ?? null;
            if ($g['milestone_progress'] && $g['progress_mode'] === 'manual' && $g['status'] !== 'completed') {
                $g['progress_pct'] = (int)round($g['milestone_progress']['done'] * 100 / $g['milestone_progress']['total']);
            }
            $g['habit_progress'] = null;
            if (!empty($g['habit_id']) && $g['progress_mode'] === 'habit') {
                $hp = $calc->forGoal($userId, $g, $g['months']);
                if ($hp !== null) {
                    if (!$withTrend) {
                        unset($hp['trend']);
                    }
                    $g['habit_progress'] = $hp;
                    if ($g['status'] !== 'completed') {
                        $g['progress_pct'] = $hp['pct'];
                    }
                }
            }
        }
        unset($g);
        return $goals;
    }

    public function getGoalDetails(int $userId, int $goalId): array
    {
        $goal = $this->decorate($userId, [$this->getOwnedGoal($userId, $goalId)], true)[0];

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
        $habitId = $this->ownedHabitId($userId, $input['habit_id'] ?? null);
        $months = $this->cleanMonths($input['months'] ?? []);

        if ($goalType === 'annual' && $targetYear === null) {
            $targetYear = Clock::year();
        }
        if ($goalType === 'monthly' && $targetMonth === null) {
            $targetMonth = Clock::month();
        }

        $this->db->beginTransaction();
        try {
            $stmt = $this->db->prepare(
                'INSERT INTO goals (user_id, goal_type, target_year, target_month, parent_goal_id, title, description, target_date, target_timeframe, status, progress_pct, habit_id, progress_mode)
                 VALUES (:uid, :gtype, :yr, :mo, :pid, :title, :desc, :tdate, :tf, "not_started", 0, :hid, :pmode)'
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
                ':hid'   => $habitId,
                ':pmode' => $habitId ? 'habit' : 'manual',
            ]);
            $goalId = (int)$this->db->lastInsertId();

            $this->addUpdate($userId, $goalId, 'created', null, 'not_started', 0, 'Goal created');
            if ($months) {
                $this->writeMonths($userId, $goalId, $months);
            }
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
        $habitId = $goal['habit_id'] !== null ? (int)$goal['habit_id'] : null;
        if (array_key_exists('habit_id', $input)) {
            $habitId = $this->ownedHabitId($userId, $input['habit_id']);
        }
        $mode = $habitId ? 'habit' : 'manual';
        // In habit mode the percentage is worked out from the habit, so manual input is ignored.
        $progress = ($mode === 'manual' && isset($input['progress_pct']))
            ? max(0, min(100, (int)$input['progress_pct']))
            : (int)$goal['progress_pct'];
        if ($mode === 'manual') {
            $ms = $this->milestoneStats($userId, $goalId);
            if ($ms['total'] > 0) {
                $progress = (int)round($ms['done'] * 100 / $ms['total']);
            }
        }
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
                        target_year = :tyear, target_month = :tmonth, target_date = :tdate, target_timeframe = :ttf,
                        habit_id = :hid, progress_mode = :pmode
                 WHERE id = :id AND user_id = :uid'
            );
            $upd->execute([
                ':hid'    => $habitId,
                ':pmode'  => $mode,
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

            $oldHabit = $goal['habit_id'] !== null ? (int)$goal['habit_id'] : null;
            if ($habitId !== $oldHabit) {
                $this->addUpdate($userId, $goalId, 'note', $goal['status'], $status, null,
                    $habitId ? 'Linked to a habit; progress now follows it' : 'Unlinked from its habit; progress is manual again');
            }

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

            if (array_key_exists('months', $input)) {
                $this->replaceMonths($userId, $goalId, $this->cleanMonths($input['months']));
            }

            $this->db->commit();
            return $this->getGoalDetails($userId, $goalId);
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    /** Replace the set of months a goal is focused on (history stays in goal_updates). */
    public function setMonths(int $userId, int $goalId, array $months): array
    {
        $this->getOwnedGoal($userId, $goalId);
        $this->db->beginTransaction();
        try {
            $this->replaceMonths($userId, $goalId, $this->cleanMonths($months));
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
        return $this->getGoalDetails($userId, $goalId);
    }

    public function addMonth(int $userId, int $goalId, string $month): array
    {
        $goal = $this->getOwnedGoal($userId, $goalId);
        if (!Validator::isValidMonth($month)) {
            Response::error('Invalid month.', 422);
        }
        $this->db->prepare('INSERT IGNORE INTO goal_months (goal_id, month_key, user_id) VALUES (:g, :m, :u)')
            ->execute([':g' => $goalId, ':m' => $month, ':u' => $userId]);
        $this->addUpdate($userId, $goalId, 'note', $goal['status'], $goal['status'], null, 'Added to ' . $month);
        return $this->getGoalDetails($userId, $goalId);
    }

    public function removeMonth(int $userId, int $goalId, string $month): array
    {
        $goal = $this->getOwnedGoal($userId, $goalId);
        if (!Validator::isValidMonth($month)) {
            Response::error('Invalid month.', 422);
        }
        $this->db->prepare('DELETE FROM goal_months WHERE goal_id = :g AND month_key = :m AND user_id = :u')
            ->execute([':g' => $goalId, ':m' => $month, ':u' => $userId]);
        $this->addUpdate($userId, $goalId, 'note', $goal['status'], $goal['status'], null, 'Removed from ' . $month);
        return $this->getGoalDetails($userId, $goalId);
    }

    private function replaceMonths(int $userId, int $goalId, array $months): void
    {
        $cur = $this->db->prepare('SELECT month_key FROM goal_months WHERE goal_id = :g AND user_id = :u');
        $cur->execute([':g' => $goalId, ':u' => $userId]);
        $old = array_column($cur->fetchAll(), 'month_key');
        sort($old);
        $new = $months;
        sort($new);
        if ($old === $new) {
            return;
        }
        $this->writeMonths($userId, $goalId, $months, true);
        $this->addUpdate($userId, $goalId, 'note', null, null, null,
            $months ? 'Focus months set: ' . implode(', ', $new) : 'Focus months cleared');
    }

    private function writeMonths(int $userId, int $goalId, array $months, bool $replace = false): void
    {
        if ($replace) {
            $this->db->prepare('DELETE FROM goal_months WHERE goal_id = :g AND user_id = :u')
                ->execute([':g' => $goalId, ':u' => $userId]);
        }
        $ins = $this->db->prepare('INSERT IGNORE INTO goal_months (goal_id, month_key, user_id) VALUES (:g, :m, :u)');
        foreach ($months as $m) {
            $ins->execute([':g' => $goalId, ':m' => $m, ':u' => $userId]);
        }
    }

    private function cleanMonths($months): array
    {
        if (!is_array($months)) {
            return [];
        }
        $out = [];
        foreach ($months as $m) {
            if (is_string($m) && Validator::isValidMonth($m)) {
                $out[$m] = $m;
            }
        }
        return array_values($out);
    }

    private function ownedHabitId(int $userId, $raw): ?int
    {
        $id = Validator::positiveInt($raw);
        if ($id === null) {
            return null;
        }
        $stmt = $this->db->prepare('SELECT id FROM habits WHERE id = :id AND user_id = :u AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([':id' => $id, ':u' => $userId]);
        if (!$stmt->fetch()) {
            Response::error('Habit not found.', 404);
        }
        return $id;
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
        $this->syncMilestoneProgress($userId, $goalId);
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

        $pct = $this->syncMilestoneProgress($userId, (int)$m['goal_id'], (bool)$next);
        $this->addUpdate($userId, (int)$m['goal_id'], 'milestone', null, null, $pct, ($next ? 'Completed' : 'Reopened') . ' milestone: ' . $m['title']);
        return $this->getGoalDetails($userId, (int)$m['goal_id']);
    }

    private function milestoneStats(int $userId, int $goalId): array
    {
        $st = $this->db->prepare(
            'SELECT COUNT(*) AS total, COALESCE(SUM(is_completed = 1), 0) AS done
             FROM goal_milestones WHERE goal_id = :g AND user_id = :u AND deleted_at IS NULL'
        );
        $st->execute([':g' => $goalId, ':u' => $userId]);
        $r = $st->fetch();
        return ['total' => (int)$r['total'], 'done' => (int)$r['done']];
    }

    /**
     * Keeps a manual goal's stored percentage in step with its milestones.
     * Returns the new percentage (or null when milestones do not drive this goal).
     */
    private function syncMilestoneProgress(int $userId, int $goalId, bool $started = false): ?int
    {
        $goal = $this->getOwnedGoal($userId, $goalId);
        if ($goal['progress_mode'] !== 'manual' || $goal['status'] === 'completed') {
            return null;
        }
        $ms = $this->milestoneStats($userId, $goalId);
        if ($ms['total'] === 0) {
            return null;
        }
        $pct = (int)round($ms['done'] * 100 / $ms['total']);
        $status = $goal['status'];
        if ($started && $status === 'not_started') {
            $status = 'in_progress';   // the first finished milestone means the goal is under way
        }
        $u = $this->db->prepare('UPDATE goals SET progress_pct = :p, status = :s WHERE id = :g AND user_id = :u');
        $u->execute([':p' => $pct, ':s' => $status, ':g' => $goalId, ':u' => $userId]);
        return $pct;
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

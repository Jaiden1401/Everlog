<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Clock;
use Everlog\Core\Database;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use PDO;

class HabitService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    public function getHabitsForMonth(int $userId, string $month): array
    {
        if (!Validator::isValidMonth($month)) {
            Response::error('Invalid month.', 422);
        }

        $monthStart = $month . '-01';
        $monthEnd = date('Y-m-t', strtotime($monthStart));

        // Permanent habits started on or before monthEnd, OR month-specific habits for this month,
        // PLUS any habit that already has logs in this month (historical preservation).
        $stmt = $this->db->prepare(
            'SELECT DISTINCT h.*
             FROM habits h
             LEFT JOIN habit_logs hl ON hl.habit_id = h.id AND hl.log_date BETWEEN :ms1 AND :me1
             WHERE h.user_id = :uid AND h.deleted_at IS NULL
               AND (
                 (h.scope = "permanent" AND h.start_date <= :me2 AND (h.end_date IS NULL OR h.end_date >= :ms2))
                 OR (h.scope = "month_specific" AND h.specific_month = :mo)
                 OR hl.id IS NOT NULL
               )
             ORDER BY FIELD(h.status, "active", "paused", "archived"), h.id ASC'
        );
        $stmt->execute([
            ':ms1' => $monthStart,
            ':me1' => $monthEnd,
            ':uid' => $userId,
            ':me2' => $monthEnd,
            ':ms2' => $monthStart,
            ':mo'  => $month,
        ]);
        $habits = $stmt->fetchAll();

        $logStmt = $this->db->prepare(
            'SELECT habit_id, log_date, status, measured_value, note
             FROM habit_logs
             WHERE user_id = :uid AND log_date BETWEEN :ms AND :me'
        );
        $logStmt->execute([':uid' => $userId, ':ms' => $monthStart, ':me' => $monthEnd]);
        $logsRaw = $logStmt->fetchAll();

        $logsByHabit = [];
        foreach ($logsRaw as $l) {
            $hid = (int)$l['habit_id'];
            $logsByHabit[$hid][$l['log_date']] = $l;
        }

        // Overall historical stats (all-time) per habit
        $statStmt = $this->db->prepare(
            'SELECT habit_id,
                    SUM(status = "completed") AS total_completed,
                    SUM(status = "partial") AS total_partial,
                    SUM(status = "relapse") AS total_relapses,
                    SUM(status = "missed") AS total_missed,
                    COUNT(*) AS total_logged
             FROM habit_logs
             WHERE user_id = :uid
             GROUP BY habit_id'
        );
        $statStmt->execute([':uid' => $userId]);
        $statsByHabit = [];
        foreach ($statStmt->fetchAll() as $s) {
            $statsByHabit[(int)$s['habit_id']] = $s;
        }

        $goalStmt = $this->db->prepare(
            'SELECT id, habit_id, title, status, goal_type FROM goals
             WHERE user_id = :uid AND habit_id IS NOT NULL AND deleted_at IS NULL'
        );
        $goalStmt->execute([':uid' => $userId]);
        $goalsByHabit = [];
        foreach ($goalStmt->fetchAll() as $g) {
            $goalsByHabit[(int)$g['habit_id']][] = $g;
        }

        foreach ($habits as &$h) {
            $hid = (int)$h['id'];
            $h['linked_goals'] = $goalsByHabit[$hid] ?? [];
            $h['logs'] = $logsByHabit[$hid] ?? [];
            $h['stats'] = $statsByHabit[$hid] ?? [
                'total_completed' => 0,
                'total_partial'   => 0,
                'total_relapses'  => 0,
                'total_missed'    => 0,
                'total_logged'    => 0,
            ];
        }

        return [
            'month'  => $month,
            'habits' => $habits,
        ];
    }

    /** An emoji, or a line-icon name such as "bi-moon-stars". Anything odd is dropped. */
    private function cleanIcon($raw): ?string
    {
        if (!is_string($raw)) {
            return null;
        }
        $v = trim($raw);
        if ($v === '' || mb_strlen($v) > 40 || preg_match('/[<>"\'&\s]/u', $v)) {
            return null;
        }
        if (strpos($v, 'bi-') === 0 && !preg_match('/^bi-[a-z0-9-]{1,30}$/', $v)) {
            return null;
        }
        return $v;
    }

    private function cleanColor($raw): ?string
    {
        return is_string($raw) && preg_match('/^#[0-9a-fA-F]{6}$/', $raw) ? strtolower($raw) : null;
    }

    /** Every live habit, for pickers (e.g. linking a goal to a habit). */
    public function listAll(int $userId): array
    {
        $stmt = $this->db->prepare(
            'SELECT id, name, icon, color, habit_type, frequency_period, status FROM habits
             WHERE user_id = :uid AND deleted_at IS NULL
             ORDER BY FIELD(status, "active", "paused", "archived"), name ASC'
        );
        $stmt->execute([':uid' => $userId]);
        return $stmt->fetchAll();
    }

    /** Month-by-month record for one habit (up to the last 12 months with data) plus all-time totals. */
    /** Every logged day of one year for a habit: date => status. */
    public function yearLogs(int $userId, int $habitId, int $year): array
    {
        $this->getOwnedHabit($userId, $habitId);
        if ($year < 1970 || $year > 2200) {
            Response::error('Invalid year.', 422);
        }
        $stmt = $this->db->prepare(
            'SELECT log_date, status FROM habit_logs
             WHERE user_id = :uid AND habit_id = :hid AND log_date BETWEEN :ys AND :ye'
        );
        $stmt->execute([':uid' => $userId, ':hid' => $habitId, ':ys' => sprintf('%04d-01-01', $year), ':ye' => sprintf('%04d-12-31', $year)]);
        $days = [];
        foreach ($stmt->fetchAll() as $r) {
            $days[$r['log_date']] = $r['status'];
        }
        return ['year' => $year, 'days' => (object)$days];
    }

    public function history(int $userId, int $habitId): array
    {
        $habit = $this->getOwnedHabit($userId, $habitId);

        $stmt = $this->db->prepare(
            'SELECT DATE_FORMAT(log_date, "%Y-%m") AS month,
                    SUM(status = "completed") AS completed,
                    SUM(status = "partial") AS partial,
                    SUM(status = "missed") AS missed,
                    SUM(status = "relapse") AS relapse,
                    COUNT(*) AS logged
             FROM habit_logs
             WHERE user_id = :uid AND habit_id = :hid
             GROUP BY month ORDER BY month DESC LIMIT 12'
        );
        $stmt->execute([':uid' => $userId, ':hid' => $habitId]);
        $rows = array_reverse($stmt->fetchAll());

        $today = Clock::today();
        $months = [];
        foreach ($rows as $r) {
            $m = $r['month'];
            $start = max($m . '-01', (string)$habit['start_date']);
            $end = min(date('Y-m-t', strtotime($m . '-01')), $today);
            $eligible = max(0, (int)floor((strtotime($end) - strtotime($start)) / 86400) + 1);
            $done = (int)$r['completed'] + 0.5 * (int)$r['partial'];
            $months[] = [
                'month'    => $m,
                'completed' => (int)$r['completed'],
                'partial'  => (int)$r['partial'],
                'missed'   => (int)$r['missed'],
                'relapse'  => (int)$r['relapse'],
                'logged'   => (int)$r['logged'],
                'eligible' => $eligible,
                'pct'      => $eligible > 0 ? (int)min(100, round($done / $eligible * 100)) : 0,
            ];
        }

        $totals = ['completed' => 0, 'partial' => 0, 'missed' => 0, 'relapse' => 0, 'logged' => 0];
        $all = $this->db->prepare(
            'SELECT SUM(status = "completed") AS completed, SUM(status = "partial") AS partial,
                    SUM(status = "missed") AS missed, SUM(status = "relapse") AS relapse, COUNT(*) AS logged,
                    MIN(log_date) AS first_log
             FROM habit_logs WHERE user_id = :uid AND habit_id = :hid'
        );
        $all->execute([':uid' => $userId, ':hid' => $habitId]);
        $t = $all->fetch() ?: [];
        foreach ($totals as $k => $_) {
            $totals[$k] = (int)($t[$k] ?? 0);
        }
        $totals['first_log'] = $t['first_log'] ?? null;

        return [
            'habit'  => ['id' => (int)$habit['id'], 'name' => $habit['name'], 'start_date' => $habit['start_date']],
            'months' => $months,
            'totals' => $totals,
        ];
    }

    public function createHabit(int $userId, array $input): array
    {
        $name = Validator::str($input['name'] ?? '', 255);
        if ($name === '') {
            Response::error('Habit name is required.', 422);
        }

        $description = Validator::nullableStr($input['description'] ?? null, 2000);
        $habitType = Validator::isValidEnum($input['habit_type'] ?? '', ['binary', 'frequency', 'quantity', 'reduce'])
            ? $input['habit_type']
            : 'binary';
        $targetValue = isset($input['target_value']) && (float)$input['target_value'] > 0 ? (float)$input['target_value'] : 1.0;
        $targetUnit = Validator::nullableStr($input['target_unit'] ?? null, 50);
        $freqPeriod = Validator::isValidEnum($input['frequency_period'] ?? '', ['daily', 'weekly', 'monthly'])
            ? $input['frequency_period']
            : 'daily';
        $scope = Validator::isValidEnum($input['scope'] ?? '', ['permanent', 'month_specific'])
            ? $input['scope']
            : 'permanent';
        $specificMonth = $scope === 'month_specific'
            ? (!empty($input['specific_month']) && Validator::isValidMonth($input['specific_month']) ? $input['specific_month'] : Clock::month())
            : null;
        $startDate = !empty($input['start_date']) && Validator::isValidDate($input['start_date'])
            ? $input['start_date']
            : ($specificMonth ? $specificMonth . '-01' : Clock::today());

        $stmt = $this->db->prepare(
            'INSERT INTO habits (user_id, name, icon, color, description, habit_type, target_value, target_unit, frequency_period, scope, specific_month, start_date, status)
             VALUES (:uid, :name, :icon, :color, :desc, :htype, :tval, :tunit, :fper, :scope, :smon, :sdate, "active")'
        );
        $stmt->execute([
            ':icon'  => $this->cleanIcon($input['icon'] ?? null),
            ':color' => $this->cleanColor($input['color'] ?? null),
            ':uid'   => $userId,
            ':name'  => $name,
            ':desc'  => $description,
            ':htype' => $habitType,
            ':tval'  => $targetValue,
            ':tunit' => $targetUnit,
            ':fper'  => $freqPeriod,
            ':scope' => $scope,
            ':smon'  => $specificMonth,
            ':sdate' => $startDate,
        ]);

        return $this->getOwnedHabit($userId, (int)$this->db->lastInsertId());
    }

    public function updateHabit(int $userId, int $habitId, array $input): array
    {
        $habit = $this->getOwnedHabit($userId, $habitId);

        $name = isset($input['name']) ? Validator::str($input['name'], 255) : $habit['name'];
        if ($name === '') {
            Response::error('Habit name cannot be empty.', 422);
        }
        $description = array_key_exists('description', $input) ? Validator::nullableStr($input['description'], 2000) : $habit['description'];
        $status = isset($input['status']) && Validator::isValidEnum($input['status'], ['active', 'paused', 'archived'])
            ? $input['status']
            : $habit['status'];
        $targetValue = isset($input['target_value']) && (float)$input['target_value'] > 0
            ? (float)$input['target_value']
            : (float)$habit['target_value'];
        $targetUnit = array_key_exists('target_unit', $input) ? Validator::nullableStr($input['target_unit'], 50) : $habit['target_unit'];
        $habitType = isset($input['habit_type']) && Validator::isValidEnum($input['habit_type'], ['binary', 'frequency', 'quantity', 'reduce'])
            ? $input['habit_type'] : $habit['habit_type'];
        $freqPeriod = isset($input['frequency_period']) && Validator::isValidEnum($input['frequency_period'], ['daily', 'weekly', 'monthly'])
            ? $input['frequency_period'] : $habit['frequency_period'];
        $scope = isset($input['scope']) && Validator::isValidEnum($input['scope'], ['permanent', 'month_specific'])
            ? $input['scope'] : $habit['scope'];
        $specificMonth = $habit['specific_month'];
        if ($scope === 'month_specific') {
            if (!empty($input['specific_month']) && Validator::isValidMonth((string)$input['specific_month'])) {
                $specificMonth = (string)$input['specific_month'];
            } elseif ($specificMonth === null) {
                $specificMonth = Clock::month();
            }
        } else {
            $specificMonth = null;
        }
        $icon = array_key_exists('icon', $input) ? $this->cleanIcon($input['icon']) : $habit['icon'];
        $color = array_key_exists('color', $input) ? $this->cleanColor($input['color']) : $habit['color'];
        $startDate = !empty($input['start_date']) && Validator::isValidDate((string)$input['start_date'])
            ? (string)$input['start_date'] : $habit['start_date'];
        $endDate = $habit['end_date'];
        if (array_key_exists('end_date', $input)) {
            $endDate = !empty($input['end_date']) && Validator::isValidDate((string)$input['end_date']) ? (string)$input['end_date'] : null;
        }

        $configChanged = $name !== $habit['name']
            || $habitType !== $habit['habit_type']
            || $freqPeriod !== $habit['frequency_period']
            || $targetUnit !== $habit['target_unit']
            || abs($targetValue - (float)$habit['target_value']) > 0.0001;

        $this->db->beginTransaction();
        try {
            if ($configChanged) {
                // Snapshot the previous configuration so past targets are never lost.
                $snap = $this->db->prepare(
                    'INSERT INTO habit_versions (user_id, habit_id, name, habit_type, target_value, target_unit, frequency_period, valid_until)
                     VALUES (:uid, :hid, :name, :htype, :tval, :tunit, :fper, :until)'
                );
                $snap->execute([
                    ':uid' => $userId, ':hid' => $habitId, ':name' => $habit['name'],
                    ':htype' => $habit['habit_type'], ':tval' => $habit['target_value'],
                    ':tunit' => $habit['target_unit'], ':fper' => $habit['frequency_period'],
                    ':until' => Clock::today(),
                ]);
            }

            $upd = $this->db->prepare(
                'UPDATE habits SET name = :name, icon = :icon, color = :color, description = :desc, status = :st, target_value = :tval, target_unit = :tunit,
                        habit_type = :htype, frequency_period = :fper, scope = :scope, specific_month = :smon,
                        start_date = :sdate, end_date = :edate
                 WHERE id = :id AND user_id = :uid'
            );
            $upd->execute([
                ':name'  => $name,
                ':icon'  => $icon,
                ':color' => $color,
                ':desc'  => $description,
                ':st'    => $status,
                ':tval'  => $targetValue,
                ':tunit' => $targetUnit,
                ':htype' => $habitType,
                ':fper'  => $freqPeriod,
                ':scope' => $scope,
                ':smon'  => $specificMonth,
                ':sdate' => $startDate,
                ':edate' => $endDate,
                ':id'    => $habitId,
                ':uid'   => $userId,
            ]);
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        return $this->getOwnedHabit($userId, $habitId);
    }

    public function logHabit(int $userId, int $habitId, array $input): array
    {
        $this->getOwnedHabit($userId, $habitId);
        $today = Clock::today();
        $logDate = !empty($input['log_date']) && Validator::isValidDate((string)$input['log_date']) ? (string)$input['log_date'] : $today;
        if ($logDate > $today) {
            Response::error('You can record a habit for today or a past day, but not the future.', 422);
        }
        $status = Validator::isValidEnum($input['status'] ?? '', ['completed', 'missed', 'relapse', 'partial'])
            ? $input['status']
            : 'completed';
        $measured = isset($input['measured_value']) && $input['measured_value'] !== '' && $input['measured_value'] !== null
            ? (float)$input['measured_value']
            : null;
        $note = Validator::nullableStr($input['note'] ?? null, 2000);

        $stmt = $this->db->prepare(
            'INSERT INTO habit_logs (user_id, habit_id, log_date, status, measured_value, note)
             VALUES (:uid, :hid, :ldate, :st, :val, :note)
             ON DUPLICATE KEY UPDATE
               status = VALUES(status),
               measured_value = VALUES(measured_value),
               note = VALUES(note)'
        );
        $stmt->execute([
            ':uid'   => $userId,
            ':hid'   => $habitId,
            ':ldate' => $logDate,
            ':st'    => $status,
            ':val'   => $measured,
            ':note'  => $note,
        ]);

        $get = $this->db->prepare('SELECT * FROM habit_logs WHERE habit_id = :hid AND log_date = :ldate AND user_id = :uid LIMIT 1');
        $get->execute([':hid' => $habitId, ':ldate' => $logDate, ':uid' => $userId]);
        return $get->fetch();
    }

    /** Removes a single day's record (an "un-tick"). The habit itself and every other day are untouched. */
    public function clearLog(int $userId, int $habitId, string $date): void
    {
        $this->getOwnedHabit($userId, $habitId);
        if (!Validator::isValidDate($date)) {
            Response::error('Invalid date.', 422);
        }
        $stmt = $this->db->prepare('DELETE FROM habit_logs WHERE habit_id = :hid AND user_id = :uid AND log_date = :d');
        $stmt->execute([':hid' => $habitId, ':uid' => $userId, ':d' => $date]);
    }

    private function getOwnedHabit(int $userId, int $habitId): array
    {
        $stmt = $this->db->prepare('SELECT * FROM habits WHERE id = :id AND user_id = :uid AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([':id' => $habitId, ':uid' => $userId]);
        $row = $stmt->fetch();
        if (!$row) {
            Response::error('Habit not found.', 404);
        }
        return $row;
    }
}

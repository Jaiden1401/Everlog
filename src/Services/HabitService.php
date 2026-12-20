<?php
declare(strict_types=1);

namespace Everlog\Services;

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
             WHERE h.user_id = :uid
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

        foreach ($habits as &$h) {
            $hid = (int)$h['id'];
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
            ? (!empty($input['specific_month']) && Validator::isValidMonth($input['specific_month']) ? $input['specific_month'] : gmdate('Y-m'))
            : null;
        $startDate = !empty($input['start_date']) && Validator::isValidDate($input['start_date'])
            ? $input['start_date']
            : ($specificMonth ? $specificMonth . '-01' : gmdate('Y-m-d'));

        $stmt = $this->db->prepare(
            'INSERT INTO habits (user_id, name, description, habit_type, target_value, target_unit, frequency_period, scope, specific_month, start_date, status)
             VALUES (:uid, :name, :desc, :htype, :tval, :tunit, :fper, :scope, :smon, :sdate, "active")'
        );
        $stmt->execute([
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

        $upd = $this->db->prepare(
            'UPDATE habits SET name = :name, description = :desc, status = :st, target_value = :tval, target_unit = :tunit
             WHERE id = :id AND user_id = :uid'
        );
        $upd->execute([
            ':name'  => $name,
            ':desc'  => $description,
            ':st'    => $status,
            ':tval'  => $targetValue,
            ':tunit' => $targetUnit,
            ':id'    => $habitId,
            ':uid'   => $userId,
        ]);

        return $this->getOwnedHabit($userId, $habitId);
    }

    public function logHabit(int $userId, int $habitId, array $input): array
    {
        $this->getOwnedHabit($userId, $habitId);
        $logDate = !empty($input['log_date']) && Validator::isValidDate($input['log_date']) ? $input['log_date'] : gmdate('Y-m-d');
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

    private function getOwnedHabit(int $userId, int $habitId): array
    {
        $stmt = $this->db->prepare('SELECT * FROM habits WHERE id = :id AND user_id = :uid LIMIT 1');
        $stmt->execute([':id' => $habitId, ':uid' => $userId]);
        $row = $stmt->fetch();
        if (!$row) {
            Response::error('Habit not found.', 404);
        }
        return $row;
    }
}

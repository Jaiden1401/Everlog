<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Clock;
use Everlog\Core\Database;
use PDO;

/**
 * Works out how a goal is going from the habit it is linked to, using the habit's
 * day records. Nothing is stored: the percentage and trend are recalculated from
 * the logs each time, so editing or backfilling a day is reflected immediately.
 *
 * Daily habits: share of days done in the period (a partial day counts half; today
 * is left out until it has a record, so the morning never drags the number down).
 * Weekly / monthly habits: each finished week or month scores min(1, done / target).
 */
class HabitProgress
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    /**
     * @param array $goal   a goals row
     * @param array $months month keys the goal is assigned to (may be empty)
     * @return array|null   null when the linked habit no longer exists
     */
    public function forGoal(int $userId, array $goal, array $months): ?array
    {
        $stmt = $this->db->prepare(
            'SELECT id, name, habit_type, target_value, frequency_period, start_date, end_date
             FROM habits WHERE id = :id AND user_id = :uid AND deleted_at IS NULL LIMIT 1'
        );
        $stmt->execute([':id' => (int)$goal['habit_id'], ':uid' => $userId]);
        $habit = $stmt->fetch();
        if (!$habit) {
            return null;
        }

        $today = Clock::today();
        [$start, $end, $fullEnd] = $this->period($goal, $months, $today);
        $from = max($start, (string)$habit['start_date']);
        $to = $end;
        $periodTo = $fullEnd;
        if ($habit['end_date'] !== null && $habit['end_date'] < $to) {
            $to = (string)$habit['end_date'];
        }
        if ($habit['end_date'] !== null && $habit['end_date'] < $periodTo) {
            $periodTo = (string)$habit['end_date'];
        }

        $result = [
            'habit'    => ['id' => (int)$habit['id'], 'name' => $habit['name'], 'habit_type' => $habit['habit_type']],
            'pct'      => 0,
            'done'     => 0.0,
            'eligible' => 0,
            'unit'     => $habit['frequency_period'] === 'daily' ? 'days' : ($habit['frequency_period'] === 'weekly' ? 'weeks' : 'months'),
            'from'     => $from,
            'to'       => $to,
            // The whole span the goal covers, and whether it has not begun yet (a goal for next year).
            'period_to' => $periodTo,
            'upcoming' => $from > $today,
            'trend'    => [],
        ];
        if ($to < $from) {
            return $result;
        }

        $logStmt = $this->db->prepare(
            'SELECT log_date, status FROM habit_logs
             WHERE user_id = :uid AND habit_id = :hid AND log_date BETWEEN :f AND :t'
        );
        $logStmt->execute([':uid' => $userId, ':hid' => (int)$habit['id'], ':f' => $from, ':t' => $to]);
        $logs = [];
        foreach ($logStmt->fetchAll() as $row) {
            $logs[$row['log_date']] = $row['status'];
        }

        $allowed = $months ? array_flip($months) : null;
        $days = [];
        $cursor = new \DateTimeImmutable($from);
        $last = new \DateTimeImmutable($to);
        while ($cursor <= $last) {
            $d = $cursor->format('Y-m-d');
            $inScope = $allowed === null || isset($allowed[substr($d, 0, 7)]);
            $skipToday = $d === $today && !isset($logs[$d]);
            if ($inScope && !$skipToday) {
                $days[] = $d;
            }
            $cursor = $cursor->modify('+1 day');
        }

        $byMonth = [];   // month => [eligible, done]
        if ($habit['frequency_period'] === 'daily') {
            $done = 0.0;
            foreach ($days as $d) {
                $score = $this->score($logs[$d] ?? null);
                $done += $score;
                $m = substr($d, 0, 7);
                $byMonth[$m] = $byMonth[$m] ?? [0, 0.0];
                $byMonth[$m][0]++;
                $byMonth[$m][1] += $score;
            }
            $eligible = count($days);
        } else {
            $needed = max(1.0, (float)$habit['target_value']);
            $groups = [];
            foreach ($days as $d) {
                $key = $habit['frequency_period'] === 'weekly'
                    ? (new \DateTimeImmutable($d))->format('o-W')
                    : substr($d, 0, 7);
                $groups[$key] = $groups[$key] ?? ['last' => $d, 'done' => 0.0];
                $groups[$key]['last'] = $d;
                $groups[$key]['done'] += $this->score($logs[$d] ?? null);
            }
            $done = 0.0;
            $eligible = 0;
            foreach ($groups as $g) {
                $ratio = min(1.0, $g['done'] / $needed);
                $finished = $habit['frequency_period'] === 'weekly'
                    ? (int)(new \DateTimeImmutable($g['last']))->format('N') === 7
                    : $g['last'] === date('Y-m-t', strtotime($g['last']));
                // A week or month still in progress only counts once its target is met.
                if (!$finished && $ratio < 1.0 && $g['last'] >= $today) {
                    continue;
                }
                $eligible++;
                $done += $ratio;
                $m = substr($g['last'], 0, 7);
                $byMonth[$m] = $byMonth[$m] ?? [0, 0.0];
                $byMonth[$m][0]++;
                $byMonth[$m][1] += $ratio;
            }
        }

        ksort($byMonth);
        foreach ($byMonth as $m => [$n, $d]) {
            $result['trend'][] = ['month' => $m, 'pct' => $n > 0 ? (int)round($d / $n * 100) : 0, 'eligible' => $n, 'done' => round($d, 1)];
        }
        $result['eligible'] = $eligible;
        $result['done'] = round($done, 1);
        $result['pct'] = $eligible > 0 ? (int)round($done / $eligible * 100) : 0;
        return $result;
    }

    private function score(?string $status): float
    {
        if ($status === 'completed') return 1.0;
        if ($status === 'partial') return 0.5;
        return 0.0;
    }

    /** The span a goal is measured over, never past today. */
    /** @return array{0:string,1:string,2:string} start, end (capped at today), and the uncapped end */
    private function period(array $goal, array $months, string $today): array
    {
        if ($months) {
            $sorted = $months;
            sort($sorted);
            $start = $sorted[0] . '-01';
            $end = date('Y-m-t', strtotime(end($sorted) . '-01'));
        } elseif ($goal['goal_type'] === 'monthly' && !empty($goal['target_month'])) {
            $start = $goal['target_month'] . '-01';
            $end = date('Y-m-t', strtotime($start));
        } elseif ($goal['goal_type'] === 'annual' && !empty($goal['target_year'])) {
            $start = sprintf('%04d-01-01', (int)$goal['target_year']);
            $end = sprintf('%04d-12-31', (int)$goal['target_year']);
        } else {
            $start = substr((string)$goal['created_at'], 0, 10);
            $end = !empty($goal['target_date']) ? (string)$goal['target_date'] : $today;
        }
        $fullEnd = $end;
        if ($end > $today) {
            $end = $today;
        }
        return [$start, $end, $fullEnd];
    }
}

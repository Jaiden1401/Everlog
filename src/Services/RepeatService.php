<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Database;
use PDO;

/**
 * Repeating events (weekly / monthly / yearly).
 *
 * Only the first occurrence of a series is stored in journal_entries. The later ones are worked
 * out here when a page needs them, and come back shaped like ordinary entries (entry_date is the
 * day of that repeat, series_start is where the series began). A single repeat can be cancelled:
 * that is a row in entry_skips, and the occurrence is then returned with cancelled_at set.
 */
class RepeatService
{
    private PDO $db;

    private const COLUMNS = 'id, entry_type, scope, entry_date, end_date, entry_time, repeat_rule, entry_month, title, content, is_significant, cancelled_at, created_at';

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    /** Repeats of every series that fall between $from and $to (inclusive), excluding each series' first day. */
    public function occurrencesBetween(int $userId, string $from, string $to): array
    {
        $stmt = $this->db->prepare(
            'SELECT ' . self::COLUMNS . ' FROM journal_entries
             WHERE user_id = :uid AND deleted_at IS NULL AND entry_type = "event"
               AND repeat_rule != "none" AND entry_date IS NOT NULL AND entry_date <= :to'
        );
        $stmt->execute([':uid' => $userId, ':to' => $to]);
        $series = $stmt->fetchAll();
        if (!$series) {
            return [];
        }

        $skips = $this->skipsFor(array_map(static fn($r) => (int)$r['id'], $series), $from, $to);
        $out = [];
        foreach ($series as $row) {
            foreach ($this->datesFor($row['repeat_rule'], $row['entry_date'], $from, $to) as $d) {
                if ($d === $row['entry_date']) {
                    continue;
                }
                $occ = $row;
                $occ['series_start'] = $row['entry_date'];
                $occ['entry_date'] = $d;
                $occ['end_date'] = null;
                $occ['entry_month'] = substr($d, 0, 7);
                $occ['cancelled_at'] = isset($skips[(int)$row['id']][$d]) ? $skips[(int)$row['id']][$d] : null;
                $out[] = $occ;
            }
        }
        usort($out, static fn($a, $b) => [$a['entry_date'], $a['entry_time'] ?? '99', $a['id']] <=> [$b['entry_date'], $b['entry_time'] ?? '99', $b['id']]);
        return $out;
    }

    /**
     * Entries as the ordinary queries return them: a series' first day keeps its own cancelled state
     * from entry_skips (not the entry's cancelled_at), and every row says whether it repeats.
     */
    public function decorate(int $userId, array $entries): array
    {
        $ids = [];
        foreach ($entries as $e) {
            if (($e['repeat_rule'] ?? 'none') !== 'none') {
                $ids[] = (int)$e['id'];
            }
        }
        if (!$ids) {
            return $entries;
        }
        $skips = $this->skipsFor($ids, '1000-01-01', '9999-12-31');
        foreach ($entries as &$e) {
            if (($e['repeat_rule'] ?? 'none') !== 'none') {
                $e['series_start'] = $e['entry_date'];
                $e['cancelled_at'] = $skips[(int)$e['id']][$e['entry_date']] ?? null;
            }
        }
        unset($e);
        return $entries;
    }

    /** Cancel / reinstate a single day of a series. */
    public function setSkipped(int $userId, int $entryId, string $day, bool $skip): ?string
    {
        if ($skip) {
            $stmt = $this->db->prepare('INSERT IGNORE INTO entry_skips (user_id, entry_id, day) VALUES (:u, :e, :d)');
            $stmt->execute([':u' => $userId, ':e' => $entryId, ':d' => $day]);
            return gmdate('Y-m-d H:i:s');
        }
        $stmt = $this->db->prepare('DELETE FROM entry_skips WHERE user_id = :u AND entry_id = :e AND day = :d');
        $stmt->execute([':u' => $userId, ':e' => $entryId, ':d' => $day]);
        return null;
    }

    private function skipsFor(array $ids, string $from, string $to): array
    {
        $in = implode(',', array_fill(0, count($ids), '?'));
        $stmt = $this->db->prepare("SELECT entry_id, day FROM entry_skips WHERE entry_id IN ($in) AND day BETWEEN ? AND ?");
        $stmt->execute(array_merge($ids, [$from, $to]));
        $map = [];
        foreach ($stmt->fetchAll() as $r) {
            $map[(int)$r['entry_id']][$r['day']] = gmdate('Y-m-d H:i:s');
        }
        return $map;
    }

    /** @return string[] the dates (YYYY-MM-DD) of a series that fall in [$from, $to]. */
    public function datesFor(string $rule, string $start, string $from, string $to): array
    {
        $out = [];
        $startDt = new \DateTimeImmutable($start);
        $toDt = new \DateTimeImmutable($to);
        $fromDt = new \DateTimeImmutable($from);
        $anchorDay = (int)$startDt->format('j');

        if ($rule === 'weekly') {
            $cur = $startDt;
            if ($fromDt > $cur) {
                $weeks = (int)ceil(($fromDt->getTimestamp() - $cur->getTimestamp()) / 604800);
                $cur = $cur->modify('+' . max(0, $weeks - 1) . ' weeks');
                while ($cur < $fromDt) {
                    $cur = $cur->modify('+1 week');
                }
            }
            for ($n = 0; $cur <= $toDt && $n < 400; $n++) {
                $out[] = $cur->format('Y-m-d');
                $cur = $cur->modify('+1 week');
            }
            return $out;
        }

        // Monthly and yearly: walk month by month; clamp the day to the length of the month.
        $step = $rule === 'yearly' ? 12 : 1;
        $y = (int)$startDt->format('Y');
        $m = (int)$startDt->format('n');
        for ($n = 0; $n < 1200; $n++) {
            $dim = (int)(new \DateTimeImmutable(sprintf('%04d-%02d-01', $y, $m)))->format('t');
            $d = new \DateTimeImmutable(sprintf('%04d-%02d-%02d', $y, $m, min($anchorDay, $dim)));
            if ($d > $toDt) {
                break;
            }
            if ($d >= $fromDt) {
                $out[] = $d->format('Y-m-d');
            }
            $m += $step;
            while ($m > 12) {
                $m -= 12;
                $y++;
            }
        }
        return $out;
    }
}

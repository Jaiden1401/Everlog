<?php
declare(strict_types=1);

namespace Everlog\Core;

use DateTimeImmutable;
use DateTimeZone;

/**
 * Single source of truth for "today" / "this month" in the signed-in user's timezone.
 * Stored timestamps (completed_at, etc.) remain UTC; only calendar-day logic uses this.
 */
class Clock
{
    private static string $timezone = 'UTC';

    public static function setTimezone(?string $timezone): void
    {
        if ($timezone !== null && $timezone !== '' && in_array($timezone, timezone_identifiers_list(), true)) {
            self::$timezone = $timezone;
        } else {
            self::$timezone = 'UTC';
        }
    }

    public static function timezone(): string
    {
        return self::$timezone;
    }

    public static function now(): DateTimeImmutable
    {
        return new DateTimeImmutable('now', new DateTimeZone(self::$timezone));
    }

    public static function today(): string
    {
        return self::now()->format('Y-m-d');
    }

    public static function tomorrow(): string
    {
        return self::now()->modify('+1 day')->format('Y-m-d');
    }

    public static function month(): string
    {
        return self::now()->format('Y-m');
    }

    public static function year(): int
    {
        return (int)self::now()->format('Y');
    }

    /** UTC timestamp string for DATETIME columns. */
    public static function utcNow(): string
    {
        return gmdate('Y-m-d H:i:s');
    }
}

<?php
declare(strict_types=1);

namespace Everlog\Core;

class Validator
{
    public static function str(mixed $value, int $maxLength = 5000): string
    {
        if (!is_string($value) && !is_numeric($value)) {
            return '';
        }
        $trimmed = trim((string)$value);
        if (function_exists('mb_substr')) {
            return mb_substr($trimmed, 0, $maxLength, 'UTF-8');
        }
        return substr($trimmed, 0, $maxLength);
    }

    public static function nullableStr(mixed $value, int $maxLength = 5000): ?string
    {
        $s = self::str($value, $maxLength);
        return $s === '' ? null : $s;
    }

    public static function isValidEmail(string $email): bool
    {
        return filter_var($email, FILTER_VALIDATE_EMAIL) !== false && strlen($email) <= 255;
    }

    public static function isValidDate(?string $date): bool
    {
        if ($date === null || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            return false;
        }
        [$y, $m, $d] = array_map('intval', explode('-', $date));
        return checkdate($m, $d, $y);
    }

    public static function isValidMonth(?string $month): bool
    {
        if ($month === null || !preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month)) {
            return false;
        }
        return true;
    }

    public static function isValidEnum(mixed $value, array $allowed): bool
    {
        return is_string($value) && in_array($value, $allowed, true);
    }

    public static function positiveInt(mixed $value): ?int
    {
        if (is_int($value)) {
            return $value > 0 ? $value : null;
        }
        if (is_string($value) && ctype_digit($value)) {
            $int = (int)$value;
            return $int > 0 ? $int : null;
        }
        return null;
    }
}

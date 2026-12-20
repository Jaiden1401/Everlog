<?php
declare(strict_types=1);

namespace Everlog\Core;

class Logger
{
    public static function error(string $message, array $context = []): void
    {
        self::write('ERROR', $message, $context);
    }

    public static function info(string $message, array $context = []): void
    {
        self::write('INFO', $message, $context);
    }

    private static function write(string $level, string $message, array $context): void
    {
        $appConfigFile = dirname(__DIR__, 2) . '/config/app.php';
        $config = file_exists($appConfigFile) ? (require $appConfigFile) : [];
        $logFile = $config['log_file'] ?? (dirname(__DIR__, 2) . '/logs/app.log');
        $logDir = dirname($logFile);

        if (!is_dir($logDir)) {
            @mkdir($logDir, 0750, true);
        }

        // Strip any sensitive keys if accidentally passed
        $blocked = ['password', 'password_hash', 'token', 'csrf', 'secret'];
        foreach ($blocked as $key) {
            unset($context[$key]);
        }

        $line = sprintf(
            "[%s] [%s] %s%s\n",
            gmdate('Y-m-d H:i:s'),
            $level,
            $message,
            empty($context) ? '' : ' ' . json_encode($context, JSON_UNESCAPED_SLASHES)
        );

        @file_put_contents($logFile, $line, FILE_APPEND | LOCK_EX);
    }
}

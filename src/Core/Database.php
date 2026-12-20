<?php
declare(strict_types=1);

namespace Everlog\Core;

use PDO;
use RuntimeException;

class Database
{
    private static ?PDO $instance = null;

    public static function setConnection(PDO $conn): void
    {
        self::$instance = $conn;
    }

    public static function getConnection(): PDO
    {
        if (self::$instance !== null) {
            return self::$instance;
        }

        $configPath = dirname(__DIR__, 2) . '/config/database.php';
        if (!file_exists($configPath)) {
            throw new RuntimeException('Database configuration file not found.');
        }

        require_once $configPath;
        $database = new \Database();
        $conn = $database->getConnection();
        if (!$conn) {
            throw new RuntimeException($database->error ?: 'Database connection failed.');
        }

        self::$instance = $conn;
        return self::$instance;
    }
}

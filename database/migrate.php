<?php
/**
 * Everlog migration runner (command line only).
 *
 *   php database/migrate.php            apply any pending migrations
 *   php database/migrate.php --status   list applied / pending migrations
 *   php database/migrate.php --baseline mark every migration as applied without running it
 *                                       (use once if the database was built from schema.sql)
 *
 * Reads the same EVERLOG_DB_* environment variables / config/database.php as the app.
 * Migration files live in database/migrations/NNN_name.sql and run in filename order.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once dirname(__DIR__) . '/config/database.php';

$database = new Database();
$pdo = $database->getConnection();
if (!$pdo) {
    fwrite(STDERR, ($database->error ?: 'Database connection failed.') . PHP_EOL);
    exit(1);
}

$flags = array_slice($argv, 1);
$statusOnly = in_array('--status', $flags, true);
$baseline = in_array('--baseline', $flags, true);

$pdo->exec(
    'CREATE TABLE IF NOT EXISTS `schema_migrations` (
        `name` VARCHAR(190) NOT NULL,
        `applied_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (`name`)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
);

$applied = array_column($pdo->query('SELECT name FROM schema_migrations')->fetchAll(), 'name');
$files = glob(__DIR__ . '/migrations/*.sql') ?: [];
sort($files);

// MySQL error codes that mean "this change is already in place".
$alreadyDone = [1050 /* table exists */, 1060 /* duplicate column */, 1061 /* duplicate key name */, 1826 /* duplicate FK name */];

foreach ($files as $file) {
    $name = basename($file);
    $isApplied = in_array($name, $applied, true);

    if ($statusOnly) {
        echo ($isApplied ? '[applied] ' : '[pending] ') . $name . PHP_EOL;
        continue;
    }
    if ($isApplied) {
        continue;
    }
    if ($baseline) {
        $pdo->prepare('INSERT IGNORE INTO schema_migrations (name) VALUES (:n)')->execute([':n' => $name]);
        echo "baselined $name" . PHP_EOL;
        continue;
    }

    echo "applying $name ..." . PHP_EOL;
    $sql = str_replace("\r\n", "\n", (string)file_get_contents($file));
    $sql = preg_replace('/^\s*--.*$/m', '', $sql);
    $statements = array_filter(array_map('trim', explode(";\n", $sql)), fn($s) => $s !== '');

    foreach ($statements as $statement) {
        $statement = rtrim($statement, "; \t\r\n");
        if ($statement === '') {
            continue;
        }
        try {
            $pdo->exec($statement);
        } catch (PDOException $e) {
            $code = (int)($e->errorInfo[1] ?? 0);
            if (in_array($code, $alreadyDone, true)) {
                echo "  skipped (already applied): " . substr(preg_replace('/\s+/', ' ', $statement), 0, 70) . PHP_EOL;
                continue;
            }
            fwrite(STDERR, "FAILED in $name: " . $e->getMessage() . PHP_EOL);
            fwrite(STDERR, "Statement: " . substr($statement, 0, 200) . PHP_EOL);
            exit(1);
        }
    }

    $pdo->prepare('INSERT IGNORE INTO schema_migrations (name) VALUES (:n)')->execute([':n' => $name]);
    echo "applied $name" . PHP_EOL;
}

echo 'Done.' . PHP_EOL;

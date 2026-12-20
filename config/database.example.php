<?php
/**
 * Database configuration template.
 * Copy this file to config/database.php and fill in your MySQL credentials,
 * or set EVERLOG_DB_* environment variables in Apache / PHP-FPM.
 */
return [
    'host'     => getenv('EVERLOG_DB_HOST') ?: 'localhost',
    'port'     => getenv('EVERLOG_DB_PORT') ?: '3306',
    'database' => getenv('EVERLOG_DB_NAME') ?: 'everlog',
    'username' => getenv('EVERLOG_DB_USER') ?: 'everlog_user',
    'password' => getenv('EVERLOG_DB_PASS') ?: '',
    'charset'  => 'utf8mb4',
];

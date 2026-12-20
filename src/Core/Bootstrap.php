<?php
declare(strict_types=1);

// Simple PSR-4-like autoloader for Everlog\ classes + global exception handler
spl_autoload_register(function (string $class): void {
    $prefix = 'Everlog\\';
    if (strncmp($class, $prefix, strlen($prefix)) !== 0) {
        return;
    }

    $relative = substr($class, strlen($prefix));
    $file = dirname(__DIR__) . '/' . str_replace('\\', '/', $relative) . '.php';
    if (file_exists($file)) {
        require_once $file;
    }
});

set_exception_handler(function (\Throwable $e): void {
    \Everlog\Core\Logger::error('Unhandled exception: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    \Everlog\Core\Response::error('An unexpected server error occurred.', 500);
});

\Everlog\Core\Auth::startSession();

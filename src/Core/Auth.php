<?php
declare(strict_types=1);

namespace Everlog\Core;

class Auth
{
    private static bool $started = false;

    public static function startSession(): void
    {
        if (self::$started || session_status() === PHP_SESSION_ACTIVE) {
            self::$started = true;
            return;
        }

        $appConfigFile = dirname(__DIR__, 2) . '/config/app.php';
        $config = file_exists($appConfigFile) ? (require $appConfigFile) : [];
        $lifetime = (int)($config['session_lifetime'] ?? 1209600);
        $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443);

        session_name($config['session_name'] ?? 'EVERLOG_SESSID');
        session_set_cookie_params([
            'lifetime' => $lifetime,
            'path'     => '/',
            'domain'   => '',
            'secure'   => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);

        ini_set('session.use_strict_mode', '1');
        ini_set('session.gc_maxlifetime', (string)$lifetime);

        session_start();
        self::$started = true;

        // Enforce inactivity expiration
        if (isset($_SESSION['last_activity']) && (time() - (int)$_SESSION['last_activity']) > $lifetime) {
            self::logoutUser();
            session_start();
        }
        $_SESSION['last_activity'] = time();
    }

    public static function getCsrfToken(): string
    {
        self::startSession();
        if (empty($_SESSION['csrf_token'])) {
            $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        }
        return $_SESSION['csrf_token'];
    }

    public static function verifyCsrf(): void
    {
        self::startSession();
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        if (in_array($method, ['GET', 'HEAD', 'OPTIONS'], true)) {
            return;
        }

        $headerToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        $sessionToken = $_SESSION['csrf_token'] ?? '';

        if ($headerToken === '' || $sessionToken === '' || !hash_equals($sessionToken, $headerToken)) {
            Response::error('Invalid or missing CSRF token. Please refresh the page.', 403);
        }
    }

    public static function getUserId(): ?int
    {
        self::startSession();
        if (!isset($_SESSION['user_id'])) {
            return null;
        }
        $id = (int)$_SESSION['user_id'];
        return $id > 0 ? $id : null;
    }

    public static function requireUserId(): int
    {
        $userId = self::getUserId();
        if ($userId === null) {
            Response::error('Authentication required.', 401);
        }
        return $userId;
    }

    public static function loginUser(int $userId): void
    {
        self::startSession();
        session_regenerate_id(true);
        $_SESSION['user_id'] = $userId;
        $_SESSION['last_activity'] = time();
        if (empty($_SESSION['csrf_token'])) {
            $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        }
    }

    public static function logoutUser(): void
    {
        self::startSession();
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $params = session_get_cookie_params();
            setcookie(
                session_name(),
                '',
                time() - 42000,
                $params['path'],
                $params['domain'],
                $params['secure'],
                $params['httponly']
            );
        }
        session_destroy();
        self::$started = false;
    }
}

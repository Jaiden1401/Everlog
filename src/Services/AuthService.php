<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Auth;
use Everlog\Core\Database;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use PDO;

class AuthService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    public function getSessionInfo(): array
    {
        $csrf = Auth::getCsrfToken();
        $userId = Auth::getUserId();

        if ($userId === null) {
            return [
                'authenticated' => false,
                'csrf_token'    => $csrf,
                'user'          => null,
                'settings'      => null,
            ];
        }

        $user = $this->getUserById($userId);
        if (!$user) {
            Auth::logoutUser();
            return [
                'authenticated' => false,
                'csrf_token'    => Auth::getCsrfToken(),
                'user'          => null,
                'settings'      => null,
            ];
        }

        $settingsService = new SettingsService();
        return [
            'authenticated' => true,
            'csrf_token'    => $csrf,
            'user'          => $user,
            'settings'      => $settingsService->getSettings($userId),
        ];
    }

    public function register(array $input): array
    {
        $email = strtolower(Validator::str($input['email'] ?? '', 255));
        $password = (string)($input['password'] ?? '');
        $displayName = Validator::nullableStr($input['display_name'] ?? null, 100);
        $timezone = Validator::str($input['timezone'] ?? 'UTC', 64);

        if (!Validator::isValidEmail($email)) {
            Response::error('Please enter a valid email address.', 422);
        }
        if (strlen($password) < 8) {
            Response::error('Password must be at least 8 characters long.', 422);
        }
        if (!in_array($timezone, timezone_identifiers_list(), true)) {
            $timezone = 'UTC';
        }

        $stmt = $this->db->prepare('SELECT id FROM users WHERE email = :email LIMIT 1');
        $stmt->execute([':email' => $email]);
        if ($stmt->fetch()) {
            Response::error('An account with this email already exists.', 409);
        }

        $hash = password_hash($password, PASSWORD_DEFAULT);

        $this->db->beginTransaction();
        try {
            $ins = $this->db->prepare(
                'INSERT INTO users (email, password_hash, display_name, timezone) VALUES (:email, :hash, :name, :tz)'
            );
            $ins->execute([
                ':email' => $email,
                ':hash'  => $hash,
                ':name'  => $displayName,
                ':tz'    => $timezone,
            ]);
            $userId = (int)$this->db->lastInsertId();

            $setIns = $this->db->prepare(
                'INSERT INTO user_settings (user_id, accent_color, week_start_day, default_view) VALUES (:uid, :accent, 1, :view)'
            );
            $setIns->execute([
                ':uid'    => $userId,
                ':accent' => 'sage',
                ':view'   => 'dashboard',
            ]);

            $this->db->commit();
        } catch (\Throwable $e) {
            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }
            throw $e;
        }

        Auth::loginUser($userId);

        $settingsService = new SettingsService();
        return [
            'authenticated' => true,
            'csrf_token'    => Auth::getCsrfToken(),
            'user'          => $this->getUserById($userId),
            'settings'      => $settingsService->getSettings($userId),
        ];
    }

    public function login(array $input): array
    {
        $email = strtolower(Validator::str($input['email'] ?? '', 255));
        $password = (string)($input['password'] ?? '');

        if ($email === '' || $password === '') {
            Response::error('Email and password are required.', 422);
        }

        $stmt = $this->db->prepare('SELECT id, password_hash FROM users WHERE email = :email LIMIT 1');
        $stmt->execute([':email' => $email]);
        $row = $stmt->fetch();

        if (!$row || !password_verify($password, $row['password_hash'])) {
            Response::error('Invalid email or password.', 401);
        }

        $userId = (int)$row['id'];
        if (password_needs_rehash($row['password_hash'], PASSWORD_DEFAULT)) {
            $newHash = password_hash($password, PASSWORD_DEFAULT);
            $upd = $this->db->prepare('UPDATE users SET password_hash = :hash WHERE id = :id');
            $upd->execute([':hash' => $newHash, ':id' => $userId]);
        }

        Auth::loginUser($userId);

        $settingsService = new SettingsService();
        return [
            'authenticated' => true,
            'csrf_token'    => Auth::getCsrfToken(),
            'user'          => $this->getUserById($userId),
            'settings'      => $settingsService->getSettings($userId),
        ];
    }

    public function logout(): array
    {
        Auth::logoutUser();
        return [
            'authenticated' => false,
            'csrf_token'    => Auth::getCsrfToken(),
        ];
    }

    public function getUserById(int $userId): ?array
    {
        $stmt = $this->db->prepare('SELECT id, email, display_name, timezone, created_at FROM users WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $userId]);
        $row = $stmt->fetch();
        if (!$row) {
            return null;
        }
        $row['id'] = (int)$row['id'];
        return $row;
    }
}

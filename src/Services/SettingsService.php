<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Database;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use PDO;

class SettingsService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    public function getSettings(int $userId): array
    {
        $stmt = $this->db->prepare(
            'SELECT u.display_name, u.timezone, u.email, s.accent_color, s.week_start_day, s.default_view
             FROM users u
             LEFT JOIN user_settings s ON s.user_id = u.id
             WHERE u.id = :uid LIMIT 1'
        );
        $stmt->execute([':uid' => $userId]);
        $row = $stmt->fetch();

        return [
            'display_name'   => $row['display_name'] ?? '',
            'email'          => $row['email'] ?? '',
            'timezone'       => $row['timezone'] ?? 'UTC',
            'accent_color'   => $row['accent_color'] ?? 'sage',
            'week_start_day' => isset($row['week_start_day']) ? (int)$row['week_start_day'] : 1,
            'default_view'   => $row['default_view'] ?? 'dashboard',
        ];
    }

    public function updateSettings(int $userId, array $input): array
    {
        $displayName = Validator::nullableStr($input['display_name'] ?? null, 100);
        $timezone = Validator::str($input['timezone'] ?? 'UTC', 64);
        if (!in_array($timezone, timezone_identifiers_list(), true)) {
            Response::error('Invalid timezone.', 422);
        }

        $accent = Validator::str($input['accent_color'] ?? 'sage', 32);
        if (!in_array($accent, ['sage', 'amber', 'slate', 'rose'], true)) {
            $accent = 'sage';
        }

        $weekStart = isset($input['week_start_day']) ? (int)$input['week_start_day'] : 1;
        if (!in_array($weekStart, [0, 1], true)) {
            $weekStart = 1;
        }

        $defaultView = Validator::str($input['default_view'] ?? 'dashboard', 32);
        if (!in_array($defaultView, ['dashboard', 'daily', 'monthly'], true)) {
            $defaultView = 'dashboard';
        }

        $this->db->beginTransaction();
        try {
            $uStmt = $this->db->prepare('UPDATE users SET display_name = :name, timezone = :tz WHERE id = :uid');
            $uStmt->execute([
                ':name' => $displayName,
                ':tz'   => $timezone,
                ':uid'  => $userId,
            ]);

            $sStmt = $this->db->prepare(
                'INSERT INTO user_settings (user_id, accent_color, week_start_day, default_view)
                 VALUES (:uid, :accent, :week, :view)
                 ON DUPLICATE KEY UPDATE
                   accent_color = VALUES(accent_color),
                   week_start_day = VALUES(week_start_day),
                   default_view = VALUES(default_view)'
            );
            $sStmt->execute([
                ':uid'    => $userId,
                ':accent' => $accent,
                ':week'   => $weekStart,
                ':view'   => $defaultView,
            ]);

            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        return $this->getSettings($userId);
    }

    public function changePassword(int $userId, array $input): void
    {
        $current = (string)($input['current_password'] ?? '');
        $next = (string)($input['new_password'] ?? '');

        if ($current === '' || strlen($next) < 8) {
            Response::error('Current password and a new password (min 8 chars) are required.', 422);
        }

        $stmt = $this->db->prepare('SELECT password_hash FROM users WHERE id = :uid LIMIT 1');
        $stmt->execute([':uid' => $userId]);
        $row = $stmt->fetch();

        if (!$row || !password_verify($current, $row['password_hash'])) {
            Response::error('Current password is incorrect.', 403);
        }

        $hash = password_hash($next, PASSWORD_DEFAULT);
        $upd = $this->db->prepare('UPDATE users SET password_hash = :hash WHERE id = :uid');
        $upd->execute([':hash' => $hash, ':uid' => $userId]);
    }
}

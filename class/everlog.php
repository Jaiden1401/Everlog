<?php

spl_autoload_register(function ($class) {
    $prefix = 'Everlog\\';
    if (strncmp($class, $prefix, strlen($prefix)) !== 0) {
        return;
    }

    $relative = substr($class, strlen($prefix));
    $file = dirname(__DIR__) . '/src/' . str_replace('\\', '/', $relative) . '.php';
    if (file_exists($file)) {
        require_once $file;
    }
});

use Everlog\Core\Auth;
use Everlog\Core\Database as CoreDatabase;
use Everlog\Core\Logger;
use Everlog\Core\Response;
use Everlog\Services\ArchiveService;
use Everlog\Services\AuthService;
use Everlog\Services\GoalService;
use Everlog\Services\HabitService;
use Everlog\Services\JournalService;
use Everlog\Services\SettingsService;
use Everlog\Services\TaskService;
use Everlog\Services\ThoughtService;

class Everlog {
    private $conn;

    public function __construct($db) {
        $this->conn = $db;
        if ($this->conn instanceof \PDO) {
            CoreDatabase::setConnection($this->conn);
        }
        Auth::startSession();
    }

    public function getConnection() {
        return $this->conn;
    }

    public function requireUserId() {
        return Auth::requireUserId();
    }

    public function verifyCsrf() {
        Auth::verifyCsrf();
    }

    public function getJsonBody() {
        return Response::getJsonBody();
    }

    public function sendSuccess($data = [], $statusCode = 200) {
        Response::success($data, $statusCode);
    }

    public function sendError($message, $statusCode = 400, $errors = []) {
        Response::error($message, $statusCode, $errors);
    }

    public function logError($message, $context = []) {
        Logger::error($message, $context);
    }

    public function auth() {
        return new AuthService();
    }

    public function archive() {
        return new ArchiveService();
    }

    public function goals() {
        return new GoalService();
    }

    public function habits() {
        return new HabitService();
    }

    public function journal() {
        return new JournalService();
    }

    public function settings() {
        return new SettingsService();
    }

    public function tasks() {
        return new TaskService();
    }

    public function thoughts() {
        return new ThoughtService();
    }

    public function getUpcomingEvents($userId, $date, $month) {
        $stmt = $this->conn->prepare(
            'SELECT id, entry_date, entry_month, title, scope
             FROM journal_entries
             WHERE user_id = :uid AND entry_type = "event" AND (entry_date >= :today OR (entry_date IS NULL AND entry_month >= :mo))
             ORDER BY COALESCE(entry_date, CONCAT(entry_month, "-01")) ASC
             LIMIT 6'
        );
        $stmt->execute([':uid' => $userId, ':today' => $date, ':mo' => $month]);
        return $stmt->fetchAll();
    }
}
?>

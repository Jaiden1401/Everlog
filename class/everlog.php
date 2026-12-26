<?php
    register_shutdown_function(function () {
        $err = error_get_last();
        if ($err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) {
            if (!headers_sent()) {
                http_response_code(500);
                header("Content-Type: application/json; charset=UTF-8");
            }
            echo json_encode([
                "success" => false,
                "message" => "Fatal error: " . $err['message'] . " in " . basename($err['file']) . ":" . $err['line']
            ]);
        }
    });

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
    use Everlog\Core\Clock;
    use Everlog\Core\Database as CoreDatabase;
    use Everlog\Core\Logger;
    use Everlog\Core\Response;
    use Everlog\Services\ArchiveService;
    use Everlog\Services\GoalService;
    use Everlog\Services\HabitService;
    use Everlog\Services\JournalService;
    use Everlog\Services\ProgressService;
    use Everlog\Services\ReviewService;
    use Everlog\Services\SearchService;
    use Everlog\Services\SettingsService;
    use Everlog\Services\TaskService;
    use Everlog\Services\ThoughtService;
    use Everlog\Services\TrashService;

    class Everlog {
        private $conn;

        public static function connect(&$error = null) {
            $error = null;
            $configFile = dirname(__DIR__) . '/config/database.php';
            $config = null;

            if (!class_exists('Database', false) && file_exists($configFile)) {
                $config = include_once $configFile;
            }

            if (class_exists('Database', false)) {
                $database = new Database();
                $conn = $database->getConnection();
                $error = $database->error ?? null;
                return $conn;
            }

            if (is_array($config)) {
                $host = $config['host'] ?? 'localhost';
                $dbname = $config['database'] ?? 'everlog';
                $user = $config['username'] ?? 'everlog';
                $pass = $config['password'] ?? '';
                $charset = $config['charset'] ?? 'utf8mb4';
                try {
                    $conn = new \PDO("mysql:host=" . $host . ";dbname=" . $dbname, $user, $pass);
                    $conn->setAttribute(\PDO::ATTR_ERRMODE, \PDO::ERRMODE_EXCEPTION);
                    $conn->setAttribute(\PDO::ATTR_DEFAULT_FETCH_MODE, \PDO::FETCH_ASSOC);
                    $conn->exec("set names " . $charset);
                    return $conn;
                } catch (\PDOException $e) {
                    $error = "Database could not be connected: " . $e->getMessage();
                    return null;
                }
            }

            $error = "Database configuration is invalid or missing in config/database.php.";
            return null;
        }

        public function __construct($db) {
            $this->conn = $db;
            if ($this->conn instanceof \PDO) {
                CoreDatabase::setConnection($this->conn);
            }
            $this->safeStartSession();
        }

        private function safeStartSession() {
            try {
                if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
                    Auth::startSession();
                }
            } catch (\Throwable $e) {
                // Keep auth endpoints working even if session storage is misconfigured
            }
        }

        // --- SESSION INFO ---
        public function getSessionInfo() {
            $csrf = '';
            $userId = null;
            try {
                $csrf = Auth::getCsrfToken();
                $userId = Auth::getUserId();
            } catch (\Throwable $e) {
                // Fall back to unauthenticated response
            }

            if ($userId === null) {
                return [
                    "success" => true,
                    "authenticated" => false,
                    "csrf_token" => $csrf,
                    "user" => null,
                    "settings" => null
                ];
            }

            try {
                $stmt = $this->conn->prepare("SELECT id, email, display_name, timezone, created_at FROM users WHERE id = :id LIMIT 1");
                $stmt->bindParam(":id", $userId, \PDO::PARAM_INT);
                $stmt->execute();
                $user = $stmt->fetch(\PDO::FETCH_ASSOC);

                if (!$user) {
                    Auth::logoutUser();
                    return [
                        "success" => true,
                        "authenticated" => false,
                        "csrf_token" => Auth::getCsrfToken(),
                        "user" => null,
                        "settings" => null
                    ];
                }

                $user['id'] = (int)$user['id'];
                return [
                    "success" => true,
                    "authenticated" => true,
                    "csrf_token" => $csrf,
                    "user" => $user,
                    "settings" => $this->fetchUserSettings($userId, $user)
                ];
            } catch (\Throwable $e) {
                return [
                    "success" => false,
                    "authenticated" => false,
                    "message" => "Session check failed: " . $e->getMessage()
                ];
            }
        }

        private function fetchUserSettings($userId, $userRow) {
            $sQuery = "SELECT accent_color, week_start_day, default_view FROM user_settings WHERE user_id = :user_id LIMIT 1";
            $sStmt = $this->conn->prepare($sQuery);
            $sStmt->bindParam(":user_id", $userId, \PDO::PARAM_INT);
            $sStmt->execute();
            $sRow = $sStmt->fetch(\PDO::FETCH_ASSOC);

            return [
                "display_name" => $userRow['display_name'] ?? '',
                "email" => $userRow['email'] ?? '',
                "timezone" => $userRow['timezone'] ?? 'UTC',
                "accent_color" => $sRow['accent_color'] ?? 'sage',
                "week_start_day" => isset($sRow['week_start_day']) ? (int)$sRow['week_start_day'] : 1,
                "default_view" => $sRow['default_view'] ?? 'dashboard'
            ];
        }

        // --- REGISTER METHOD ---
        public function register($email, $password, $displayName = null, $timezone = 'UTC') {
            try {
                $cleanEmail = strtolower(trim(htmlspecialchars(strip_tags((string)$email))));
                $rawPassword = (string)$password;

                if (!filter_var($cleanEmail, FILTER_VALIDATE_EMAIL)) {
                    return ["success" => false, "message" => "Please enter a valid email address."];
                }
                if (strlen($rawPassword) < 8) {
                    return ["success" => false, "message" => "Password must be at least 8 characters long."];
                }

                $cleanName = $displayName !== null ? trim(htmlspecialchars(strip_tags((string)$displayName))) : null;
                if ($cleanName === '') {
                    $cleanName = null;
                }

                $cleanTz = trim((string)$timezone);
                if ($cleanTz === '' || !in_array($cleanTz, timezone_identifiers_list(), true)) {
                    $cleanTz = 'UTC';
                }

                $checkQuery = "SELECT id FROM users WHERE email = :email LIMIT 1";
                $checkStmt = $this->conn->prepare($checkQuery);
                $checkStmt->bindParam(":email", $cleanEmail);
                $checkStmt->execute();

                if ($checkStmt->rowCount() > 0) {
                    return ["success" => false, "message" => "An account with this email already exists."];
                }

                $hashedPassword = password_hash($rawPassword, PASSWORD_DEFAULT);

                $insertQuery = "INSERT INTO users SET email = :email, password_hash = :password_hash, display_name = :display_name, timezone = :timezone";
                $insertStmt = $this->conn->prepare($insertQuery);
                $insertStmt->bindParam(":email", $cleanEmail);
                $insertStmt->bindParam(":password_hash", $hashedPassword);
                $insertStmt->bindValue(":display_name", $cleanName, $cleanName === null ? \PDO::PARAM_NULL : \PDO::PARAM_STR);
                $insertStmt->bindParam(":timezone", $cleanTz);

                if ($insertStmt->execute()) {
                    $newUserId = (int)$this->conn->lastInsertId();

                    $settingsQuery = "INSERT INTO user_settings (user_id, accent_color, week_start_day, default_view) VALUES (:user_id, :accent_color, 1, :default_view)";
                    $settingsStmt = $this->conn->prepare($settingsQuery);
                    $accent = 'sage';
                    $view = 'dashboard';
                    $settingsStmt->bindParam(":user_id", $newUserId, \PDO::PARAM_INT);
                    $settingsStmt->bindParam(":accent_color", $accent);
                    $settingsStmt->bindParam(":default_view", $view);
                    $settingsStmt->execute();

                    $csrf = '';
                    try {
                        Auth::loginUser($newUserId);
                        $csrf = Auth::getCsrfToken();
                    } catch (\Throwable $e) {
                        // Ignore session error so registration still succeeds
                    }

                    return [
                        "success" => true,
                        "authenticated" => true,
                        "csrf_token" => $csrf,
                        "message" => "User registered.",
                        "userID" => $newUserId,
                        "user" => [
                            "id" => $newUserId,
                            "email" => $cleanEmail,
                            "display_name" => $cleanName,
                            "timezone" => $cleanTz
                        ],
                        "settings" => [
                            "display_name" => $cleanName ?? '',
                            "email" => $cleanEmail,
                            "timezone" => $cleanTz,
                            "accent_color" => $accent,
                            "week_start_day" => 1,
                            "default_view" => $view
                        ]
                    ];
                }

                return ["success" => false, "message" => "Could not register user."];
            } catch (\Throwable $e) {
                return [
                    "success" => false,
                    "message" => "Registration error: " . $e->getMessage() . " (" . basename($e->getFile()) . ":" . $e->getLine() . ")"
                ];
            }
        }

        // --- LOGIN METHOD ---
        public function login($email, $password) {
            try {
                $cleanEmail = strtolower(trim(htmlspecialchars(strip_tags((string)$email))));
                $rawPassword = (string)$password;

                if ($cleanEmail === '' || $rawPassword === '') {
                    return ["success" => false, "message" => "Email and password are required."];
                }

                $query = "SELECT id, email, password_hash, display_name, timezone FROM users WHERE email = :email LIMIT 1";
                $stmt = $this->conn->prepare($query);
                $stmt->bindParam(":email", $cleanEmail);
                $stmt->execute();

                if ($stmt->rowCount() > 0) {
                    $row = $stmt->fetch(\PDO::FETCH_ASSOC);

                    if (password_verify($rawPassword, $row['password_hash'])) {
                        $userId = (int)$row['id'];

                        $csrf = '';
                        try {
                            Auth::loginUser($userId);
                            $csrf = Auth::getCsrfToken();
                        } catch (\Throwable $e) {
                            // Ignore session error so login still returns user info
                        }

                        return [
                            "success" => true,
                            "authenticated" => true,
                            "csrf_token" => $csrf,
                            "message" => "Login successful.",
                            "userID" => $userId,
                            "user" => [
                                "id" => $userId,
                                "email" => $row['email'],
                                "display_name" => $row['display_name'],
                                "timezone" => $row['timezone']
                            ],
                            "settings" => $this->fetchUserSettings($userId, $row)
                        ];
                    }
                }

                return ["success" => false, "message" => "Invalid email or password."];
            } catch (\Throwable $e) {
                return [
                    "success" => false,
                    "message" => "Login error: " . $e->getMessage() . " (" . basename($e->getFile()) . ":" . $e->getLine() . ")"
                ];
            }
        }

        // --- LOGOUT METHOD ---
        public function logout() {
            $csrf = '';
            try {
                Auth::logoutUser();
                $csrf = Auth::getCsrfToken();
            } catch (\Throwable $e) {
                // Ignore session error
            }
            return [
                "success" => true,
                "authenticated" => false,
                "csrf_token" => $csrf
            ];
        }

        // --- SHARED ENDPOINT HELPERS ---
        public function requireUserId() {
            $userId = Auth::requireUserId();
            // "Today" and "this month" are always evaluated in the user's own timezone.
            try {
                $stmt = $this->conn->prepare("SELECT timezone FROM users WHERE id = :id LIMIT 1");
                $stmt->bindValue(":id", $userId, \PDO::PARAM_INT);
                $stmt->execute();
                $tz = $stmt->fetchColumn();
                Clock::setTimezone($tz ?: 'UTC');
            } catch (\Throwable $e) {
                Clock::setTimezone('UTC');
            }
            return $userId;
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

        public function search() {
            return new SearchService();
        }

        public function progress() {
            return new ProgressService();
        }

        public function reviews() {
            return new ReviewService();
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

        public function trash() {
            return new TrashService();
        }

        public function getUpcomingEvents($userId, $date, $month) {
            $stmt = $this->conn->prepare(
                'SELECT id, entry_date, end_date, entry_time, repeat_rule, entry_month, title, scope, cancelled_at
                 FROM journal_entries
                 WHERE user_id = :uid AND deleted_at IS NULL AND entry_type = "event" AND (COALESCE(end_date, entry_date) >= :today OR (entry_date IS NULL AND entry_month >= :mo))
                 ORDER BY COALESCE(entry_date, CONCAT(entry_month, "-01")) ASC
                 LIMIT 6'
            );
            $stmt->execute([':uid' => $userId, ':today' => $date, ':mo' => $month]);
            $repeats = new \Everlog\Services\RepeatService();
            $rows = $repeats->decorate($userId, $stmt->fetchAll());
            // Repeats in the next two months join the list, then the nearest six are kept.
            $rows = array_merge($rows, $repeats->occurrencesBetween($userId, $date, date('Y-m-d', strtotime($date . ' +60 days'))));
            usort($rows, static function ($a, $b) {
                return [$a['entry_date'] ?: ($a['entry_month'] . '-01'), $a['entry_time'] ?? '99'] <=> [$b['entry_date'] ?: ($b['entry_month'] . '-01'), $b['entry_time'] ?? '99'];
            });
            return array_slice($rows, 0, 6);
        }
    }
?>

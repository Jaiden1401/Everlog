<?php
    class Database {
        private $host;
        private $database_name;
        private $username;
        private $password;

        public $conn;
        public $error;

        public function __construct() {
            $this->host = getenv('EVERLOG_DB_HOST') ?: "localhost";
            $this->database_name = getenv('EVERLOG_DB_NAME') ?: "everlog";
            $this->username = getenv('EVERLOG_DB_USER') ?: "everlog";
            $this->password = getenv('EVERLOG_DB_PASS') ?: "54hFaiVM2A^rdD";
        }

        public function getConnection() {
            $this->conn = null;
            $this->error = null;
            try {
                $this->conn = new PDO(
                    "mysql:host=" . $this->host . ";dbname=" . $this->database_name,
                    $this->username,
                    $this->password
                );
                $this->conn->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
                $this->conn->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
                $this->conn->exec("set names utf8mb4");
            } catch (PDOException $exception) {
                $this->error = "Database could not be connected: " . $exception->getMessage();
            }
            return $this->conn;
        }
    }
?>

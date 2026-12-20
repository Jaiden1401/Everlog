<?php
// Required headers
header("Access-Control-Allow-Origin: *");
header("Content-Type: application/json; charset=UTF-8");
header("Access-Control-Allow-Methods: OPTIONS,GET,POST,PUT,DELETE");
header("Access-Control-Max-Age: 3600");
header("Access-Control-Allow-Headers: Content-Type, Access-Control-Allow-Headers, Authorization, X-Requested-With, X-CSRF-Token");

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

include_once '../config/database.php';
include_once '../class/everlog.php';

try {
    $database = new Database();
    $db = $database->getConnection();

    if (!$db) {
        http_response_code(500);
        echo json_encode(["success" => false, "message" => $database->error ?: "Database could not be connected."]);
        exit();
    }

    $app = new Everlog($db);

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $action = $_GET['action'] ?? '';

    if ($method === 'GET' && $action === 'session') {
        http_response_code(200);
        echo json_encode($app->getSessionInfo());
        exit();
    }

    $rawBody = file_get_contents("php://input");
    $data = json_decode($rawBody);
    if ($action === '' && isset($data->action)) {
        $action = (string)$data->action;
    }

    if ($method !== 'POST') {
        http_response_code(405);
        echo json_encode(["success" => false, "message" => "Method not allowed."]);
        exit();
    }

    if ($action === 'register') {
        if (!empty($data->email) && !empty($data->password)) {
            $displayName = isset($data->display_name) ? $data->display_name : null;
            $timezone = isset($data->timezone) ? $data->timezone : 'UTC';
            $result = $app->register($data->email, $data->password, $displayName, $timezone);
            http_response_code($result['success'] ? 201 : 400);
            echo json_encode($result);
        } else {
            http_response_code(422);
            echo json_encode(["success" => false, "message" => "Email and password are required."]);
        }
        exit();
    }

    if ($action === 'login') {
        if (!empty($data->email) && !empty($data->password)) {
            $result = $app->login($data->email, $data->password);
            http_response_code($result['success'] ? 200 : 401);
            echo json_encode($result);
        } else {
            http_response_code(422);
            echo json_encode(["success" => false, "message" => "Email and password are required."]);
        }
        exit();
    }

    if ($action === 'logout') {
        http_response_code(200);
        echo json_encode($app->logout());
        exit();
    }

    http_response_code(400);
    echo json_encode(["success" => false, "message" => "Unknown auth action."]);
} catch (\Throwable $e) {
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => $e->getMessage() . " (" . basename($e->getFile()) . ":" . $e->getLine() . ")"
    ]);
}
?>

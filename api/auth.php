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

$database = new Database();
$db = $database->getConnection();
if (!$db) {
    http_response_code(500);
    echo json_encode(["success" => false, "message" => $database->error ?: "Database connection failed."]);
    exit();
}

$app = new Everlog($db);

try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $action = $_GET['action'] ?? '';
    $service = $app->auth();

    if ($method === 'GET' && $action === 'session') {
        $app->sendSuccess($service->getSessionInfo());
    }

    $app->verifyCsrf();
    $body = $app->getJsonBody();
    if ($action === '' && isset($body['action'])) {
        $action = (string)$body['action'];
    }

    if ($method !== 'POST') {
        $app->sendError('Method not allowed.', 405);
    }

    switch ($action) {
        case 'register':
            $app->sendSuccess($service->register($body), 201);
            break;
        case 'login':
            $app->sendSuccess($service->login($body));
            break;
        case 'logout':
            $app->sendSuccess($service->logout());
            break;
        default:
            $app->sendError('Unknown auth action.', 400);
    }
} catch (\Throwable $e) {
    $app->logError('Auth endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

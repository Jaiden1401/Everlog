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
    $userId = $app->requireUserId();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $service = $app->settings();

    if ($method === 'GET') {
        $app->sendSuccess(['settings' => $service->getSettings($userId)]);
    }

    $app->verifyCsrf();
    $body = $app->getJsonBody();
    $action = $_GET['action'] ?? ($body['action'] ?? 'update');

    if ($method === 'POST' || $method === 'PUT') {
        if ($action === 'password') {
            $service->changePassword($userId, $body);
            $app->sendSuccess(['message' => 'Password updated successfully.']);
        }
        $updated = $service->updateSettings($userId, $body);
        $app->sendSuccess(['settings' => $updated, 'message' => 'Settings saved.']);
    }

    $app->sendError('Method not allowed.', 405);
} catch (\Throwable $e) {
    $app->logError('Settings endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

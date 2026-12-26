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

include_once __DIR__ . '/../class/everlog.php';

use Everlog\Core\Validator;

$dbError = null;
$db = Everlog::connect($dbError);
if (!$db) {
    http_response_code(500);
    echo json_encode(["success" => false, "message" => $dbError ?: "Database connection failed."]);
    exit();
}

$app = new Everlog($db);

try {
    $userId = $app->requireUserId();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $service = $app->journal();

    if ($method === 'GET') {
        $month = $_GET['month'] ?? \Everlog\Core\Clock::month();
        $app->sendSuccess($service->getMonthlyPage($userId, $month));
    }

    $app->verifyCsrf();
    $body = $app->getJsonBody();
    $action = $_GET['action'] ?? ($body['action'] ?? '');

    if ($method === 'POST' && $action === 'set_headline') {
        $entryId = Validator::positiveInt($body['entry_id'] ?? null);
        if (!$entryId) $app->sendError('Valid entry_id is required.', 422);
        $app->sendSuccess($service->setHeadline($userId, (string)($body['date'] ?? ''), $entryId));
    }

    if ($method === 'POST' && $action === 'save_reflection') {
        $month = (string)($body['month'] ?? \Everlog\Core\Clock::month());
        $app->sendSuccess(['reflection' => $service->saveReflection($userId, $month, $body)]);
    }

    $app->sendError('Invalid request.', 400);
} catch (\Throwable $e) {
    $app->logError('Monthly endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

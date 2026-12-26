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
        $date = $_GET['date'] ?? \Everlog\Core\Clock::today();
        $app->sendSuccess($service->getDailyPage($userId, $date));
    }

    $app->verifyCsrf();
    $body = $app->getJsonBody();
    $action = $_GET['action'] ?? ($body['action'] ?? '');

    if ($method === 'POST') {
        if ($action === 'create_entry') {
            $body['scope'] = $body['scope'] ?? 'daily';
            $app->sendSuccess(['entry' => $service->createEntry($userId, $body)], 201);
        }
        if ($action === 'update_entry') {
            $id = Validator::positiveInt($body['id'] ?? null);
            if (!$id) $app->sendError('Valid entry id is required.', 422);
            $app->sendSuccess(['entry' => $service->updateEntry($userId, $id, $body)]);
        }
        if ($action === 'cancel_entry' || $action === 'reinstate_entry') {
            $id = Validator::positiveInt($body['id'] ?? null);
            if (!$id) $app->sendError('Valid entry id is required.', 422);
            $app->sendSuccess(['entry' => $service->setEntryCancelled($userId, $id, $action === 'cancel_entry', isset($body['day']) ? (string)$body['day'] : null)]);
        }
        if ($action === 'set_mood') {
            $app->sendSuccess(['mood' => $service->setMood($userId, (string)($body['date'] ?? ''), $body['mood'] ?? null, $body['note'] ?? null)]);
        }
        if ($action === 'delete_entry') {
            $id = Validator::positiveInt($body['id'] ?? null);
            if (!$id) $app->sendError('Valid entry id is required.', 422);
            $service->deleteEntry($userId, $id);
            $app->sendSuccess(['message' => 'Entry deleted.']);
        }
    }

    $app->sendError('Invalid request.', 400);
} catch (\Throwable $e) {
    $app->logError('Daily endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

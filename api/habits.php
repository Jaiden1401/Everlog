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
    $service = $app->habits();

    if ($method === 'GET') {
        $getAction = $_GET['action'] ?? '';
        if ($getAction === 'list') {
            $app->sendSuccess(['habits' => $service->listAll($userId)]);
        }
        if ($getAction === 'history') {
            $hid = Validator::positiveInt($_GET['habit_id'] ?? null);
            if (!$hid) $app->sendError('Valid habit_id is required.', 422);
            $app->sendSuccess($service->history($userId, $hid));
        }
        if ($getAction === 'year_logs') {
            $hid = Validator::positiveInt($_GET['habit_id'] ?? null);
            if (!$hid) $app->sendError('Valid habit_id is required.', 422);
            $app->sendSuccess($service->yearLogs($userId, $hid, (int)($_GET['year'] ?? \Everlog\Core\Clock::year())));
        }
        $month = $_GET['month'] ?? \Everlog\Core\Clock::month();
        $app->sendSuccess($service->getHabitsForMonth($userId, $month));
    }

    $app->verifyCsrf();
    $body = $app->getJsonBody();
    $action = $_GET['action'] ?? ($body['action'] ?? 'create');

    if ($method !== 'POST' && $method !== 'PUT') {
        $app->sendError('Method not allowed.', 405);
    }

    switch ($action) {
        case 'create':
            $app->sendSuccess(['habit' => $service->createHabit($userId, $body)], 201);
            break;
        case 'update':
            $habitId = Validator::positiveInt($body['id'] ?? null);
            if (!$habitId) $app->sendError('Valid habit id is required.', 422);
            $app->sendSuccess(['habit' => $service->updateHabit($userId, $habitId, $body)]);
            break;
        case 'log':
            $habitId = Validator::positiveInt($body['habit_id'] ?? null);
            if (!$habitId) $app->sendError('Valid habit_id is required.', 422);
            $app->sendSuccess(['log' => $service->logHabit($userId, $habitId, $body)]);
            break;
        case 'clear_log':
            $habitId = Validator::positiveInt($body['habit_id'] ?? null);
            if (!$habitId) $app->sendError('Valid habit_id is required.', 422);
            $service->clearLog($userId, $habitId, (string)($body['log_date'] ?? ''));
            $app->sendSuccess(['message' => 'Record cleared.']);
            break;
        default:
            $app->sendError('Unknown habit action.', 400);
    }
} catch (\Throwable $e) {
    $app->logError('Habits endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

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
    $service = $app->goals();

    if ($method === 'GET') {
        if (!empty($_GET['id'])) {
            $goalId = Validator::positiveInt($_GET['id']);
            if (!$goalId) $app->sendError('Invalid goal id.', 422);
            $app->sendSuccess(['goal' => $service->getGoalDetails($userId, $goalId)]);
        }
        if (!empty($_GET['scope_month'])) {
            $app->sendSuccess(['goals' => $service->goalsForMonth($userId, (string)$_GET['scope_month'])]);
        }
        $type = $_GET['goal_type'] ?? null;
        $year = isset($_GET['year']) && $_GET['year'] !== '' ? (int)$_GET['year'] : null;
        $month = $_GET['month'] ?? null;
        $app->sendSuccess(['goals' => $service->listGoals($userId, $type, $year, $month)]);
    }

    $app->verifyCsrf();
    $body = $app->getJsonBody();
    $action = $_GET['action'] ?? ($body['action'] ?? 'create');

    if ($method !== 'POST' && $method !== 'PUT') {
        $app->sendError('Method not allowed.', 405);
    }

    switch ($action) {
        case 'create':
            $app->sendSuccess(['goal' => $service->createGoal($userId, $body)], 201);
            break;
        case 'update':
            $goalId = Validator::positiveInt($body['id'] ?? null);
            if (!$goalId) $app->sendError('Valid goal id is required.', 422);
            $app->sendSuccess(['goal' => $service->updateGoal($userId, $goalId, $body)]);
            break;
        case 'add_milestone':
            $goalId = Validator::positiveInt($body['goal_id'] ?? null);
            if (!$goalId) $app->sendError('Valid goal_id is required.', 422);
            $app->sendSuccess(['goal' => $service->addMilestone($userId, $goalId, (string)($body['title'] ?? ''))], 201);
            break;
        case 'update_milestone':
            $mid = Validator::positiveInt($body['milestone_id'] ?? null);
            if (!$mid) $app->sendError('Valid milestone_id is required.', 422);
            $app->sendSuccess(['goal' => $service->updateMilestone($userId, $mid, (string)($body['title'] ?? ''))]);
            break;
        case 'toggle_milestone':
            $mid = Validator::positiveInt($body['milestone_id'] ?? null);
            if (!$mid) $app->sendError('Valid milestone_id is required.', 422);
            $app->sendSuccess(['goal' => $service->toggleMilestone($userId, $mid)]);
            break;
        case 'set_months':
            $goalId = Validator::positiveInt($body['goal_id'] ?? null);
            if (!$goalId) $app->sendError('Valid goal_id is required.', 422);
            $app->sendSuccess(['goal' => $service->setMonths($userId, $goalId, (array)($body['months'] ?? []))]);
            break;
        case 'add_month':
        case 'remove_month':
            $goalId = Validator::positiveInt($body['goal_id'] ?? null);
            if (!$goalId) $app->sendError('Valid goal_id is required.', 422);
            $m = (string)($body['month'] ?? '');
            $goal = $action === 'add_month' ? $service->addMonth($userId, $goalId, $m) : $service->removeMonth($userId, $goalId, $m);
            $app->sendSuccess(['goal' => $goal]);
            break;
        default:
            $app->sendError('Unknown goal action.', 400);
    }
} catch (\Throwable $e) {
    $app->logError('Goals endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

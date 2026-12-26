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
    $service = $app->tasks();

    if ($method === 'GET') {
        $action = $_GET['action'] ?? '';
        if ($action === 'history') {
            $taskId = Validator::positiveInt($_GET['task_id'] ?? null);
            if (!$taskId) {
                $app->sendError('Valid task_id is required.', 422);
            }
            $app->sendSuccess(['task' => $service->getTaskDetails($userId, $taskId)]);
        }
        if ($action === 'open') {
            $app->sendSuccess(['tasks' => $service->getOpenTasks($userId), 'overdue_count' => $service->countOverdue($userId)]);
        }
        if ($action === 'recurrences') {
            $app->sendSuccess(['recurrences' => $service->listRecurrenceRules($userId)]);
        }
        $app->sendError('Invalid GET action.', 400);
    }

    $app->verifyCsrf();
    $body = $app->getJsonBody();
    $action = $_GET['action'] ?? ($body['action'] ?? '');

    if ($method !== 'POST' && $method !== 'PUT') {
        $app->sendError('Method not allowed.', 405);
    }

    switch ($action) {
        case 'create':
            $app->sendSuccess(['task' => $service->createTask($userId, $body)], 201);
            break;
        case 'toggle':
            $occId = Validator::positiveInt($body['occurrence_id'] ?? null);
            if (!$occId) $app->sendError('Valid occurrence_id is required.', 422);
            $app->sendSuccess($service->toggleOccurrence($userId, $occId));
            break;
        case 'cancel':
        case 'reinstate':
            $occId = Validator::positiveInt($body['occurrence_id'] ?? null);
            if (!$occId) $app->sendError('Valid occurrence_id is required.', 422);
            $app->sendSuccess($service->setCancelled($userId, $occId, $action === 'cancel'));
            break;
        case 'unschedule':
            $occId = Validator::positiveInt($body['occurrence_id'] ?? null);
            if (!$occId) $app->sendError('Valid occurrence_id is required.', 422);
            $app->sendSuccess($service->unscheduleFromDay($userId, $occId));
            break;
        case 'migrate':
            $occId = Validator::positiveInt($body['occurrence_id'] ?? null);
            if (!$occId) $app->sendError('Valid occurrence_id is required.', 422);
            $app->sendSuccess($service->migrateOccurrence(
                $userId,
                $occId,
                isset($body['to_date']) ? (string)$body['to_date'] : null,
                isset($body['to_month']) ? (string)$body['to_month'] : null
            ));
            break;
        case 'schedule_monthly':
            $taskId = Validator::positiveInt($body['task_id'] ?? null);
            $toDate = (string)($body['to_date'] ?? '');
            if (!$taskId) $app->sendError('Valid task_id is required.', 422);
            $app->sendSuccess($service->scheduleMonthlyTaskToDay($userId, $taskId, $toDate));
            break;
        case 'update':
            $taskId = Validator::positiveInt($body['task_id'] ?? null);
            if (!$taskId) $app->sendError('Valid task_id is required.', 422);
            $app->sendSuccess(['task' => $service->updateTask($userId, $taskId, $body)]);
            break;
        case 'create_recurrence':
            $app->sendSuccess(['recurrence' => $service->createRecurrenceRule($userId, $body)], 201);
            break;
        case 'make_recurring':
            $taskId = Validator::positiveInt($body['task_id'] ?? null);
            if (!$taskId) $app->sendError('Valid task_id is required.', 422);
            $app->sendSuccess(['task' => $service->makeTaskRecurring($userId, $taskId, $body)]);
            break;
        case 'update_recurrence':
            $ruleId = Validator::positiveInt($body['rule_id'] ?? null);
            if (!$ruleId) $app->sendError('Valid rule_id is required.', 422);
            $app->sendSuccess(['recurrence' => $service->updateRecurrenceRule($userId, $ruleId, $body)]);
            break;
        case 'recurrence_status':
            $ruleId = Validator::positiveInt($body['rule_id'] ?? null);
            $status = (string)($body['status'] ?? '');
            if (!$ruleId) $app->sendError('Valid rule_id is required.', 422);
            $service->updateRecurrenceStatus($userId, $ruleId, $status);
            $app->sendSuccess(['message' => 'Recurrence updated.']);
            break;
        default:
            $app->sendError('Unknown task action.', 400);
    }
} catch (\Throwable $e) {
    $app->logError('Tasks endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Bootstrap.php';

use Everlog\Core\Auth;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use Everlog\Services\TaskService;

$userId = Auth::requireUserId();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$service = new TaskService();

if ($method === 'GET') {
    $action = $_GET['action'] ?? '';
    if ($action === 'history') {
        $taskId = Validator::positiveInt($_GET['task_id'] ?? null);
        if (!$taskId) {
            Response::error('Valid task_id is required.', 422);
        }
        Response::success(['task' => $service->getTaskDetails($userId, $taskId)]);
    }
    if ($action === 'recurrences') {
        Response::success(['recurrences' => $service->listRecurrenceRules($userId)]);
    }
    Response::error('Invalid GET action.', 400);
}

Auth::verifyCsrf();
$body = Response::getJsonBody();
$action = $_GET['action'] ?? ($body['action'] ?? '');

if ($method !== 'POST' && $method !== 'PUT') {
    Response::error('Method not allowed.', 405);
}

switch ($action) {
    case 'create':
        Response::success(['task' => $service->createTask($userId, $body)], 201);
        break;
    case 'toggle':
        $occId = Validator::positiveInt($body['occurrence_id'] ?? null);
        if (!$occId) Response::error('Valid occurrence_id is required.', 422);
        Response::success($service->toggleOccurrence($userId, $occId));
        break;
    case 'migrate':
        $occId = Validator::positiveInt($body['occurrence_id'] ?? null);
        $toDate = (string)($body['to_date'] ?? '');
        if (!$occId) Response::error('Valid occurrence_id is required.', 422);
        Response::success($service->migrateOccurrence($userId, $occId, $toDate));
        break;
    case 'schedule_monthly':
        $taskId = Validator::positiveInt($body['task_id'] ?? null);
        $toDate = (string)($body['to_date'] ?? '');
        if (!$taskId) Response::error('Valid task_id is required.', 422);
        Response::success($service->scheduleMonthlyTaskToDay($userId, $taskId, $toDate));
        break;
    case 'update':
        $taskId = Validator::positiveInt($body['task_id'] ?? null);
        if (!$taskId) Response::error('Valid task_id is required.', 422);
        Response::success(['task' => $service->updateTask($userId, $taskId, $body)]);
        break;
    case 'create_recurrence':
        Response::success(['recurrence' => $service->createRecurrenceRule($userId, $body)], 201);
        break;
    case 'recurrence_status':
        $ruleId = Validator::positiveInt($body['rule_id'] ?? null);
        $status = (string)($body['status'] ?? '');
        if (!$ruleId) Response::error('Valid rule_id is required.', 422);
        $service->updateRecurrenceStatus($userId, $ruleId, $status);
        Response::success(['message' => 'Recurrence updated.']);
        break;
    default:
        Response::error('Unknown task action.', 400);
}

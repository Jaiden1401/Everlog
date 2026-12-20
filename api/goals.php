<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Bootstrap.php';

use Everlog\Core\Auth;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use Everlog\Services\GoalService;

$userId = Auth::requireUserId();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$service = new GoalService();

if ($method === 'GET') {
    if (!empty($_GET['id'])) {
        $goalId = Validator::positiveInt($_GET['id']);
        if (!$goalId) Response::error('Invalid goal id.', 422);
        Response::success(['goal' => $service->getGoalDetails($userId, $goalId)]);
    }
    $type = $_GET['goal_type'] ?? null;
    $year = isset($_GET['year']) && $_GET['year'] !== '' ? (int)$_GET['year'] : null;
    $month = $_GET['month'] ?? null;
    Response::success(['goals' => $service->listGoals($userId, $type, $year, $month)]);
}

Auth::verifyCsrf();
$body = Response::getJsonBody();
$action = $_GET['action'] ?? ($body['action'] ?? 'create');

if ($method !== 'POST' && $method !== 'PUT') {
    Response::error('Method not allowed.', 405);
}

switch ($action) {
    case 'create':
        Response::success(['goal' => $service->createGoal($userId, $body)], 201);
        break;
    case 'update':
        $goalId = Validator::positiveInt($body['id'] ?? null);
        if (!$goalId) Response::error('Valid goal id is required.', 422);
        Response::success(['goal' => $service->updateGoal($userId, $goalId, $body)]);
        break;
    case 'add_milestone':
        $goalId = Validator::positiveInt($body['goal_id'] ?? null);
        if (!$goalId) Response::error('Valid goal_id is required.', 422);
        Response::success(['goal' => $service->addMilestone($userId, $goalId, (string)($body['title'] ?? ''))], 201);
        break;
    case 'toggle_milestone':
        $mid = Validator::positiveInt($body['milestone_id'] ?? null);
        if (!$mid) Response::error('Valid milestone_id is required.', 422);
        Response::success(['goal' => $service->toggleMilestone($userId, $mid)]);
        break;
    default:
        Response::error('Unknown goal action.', 400);
}

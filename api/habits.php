<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Bootstrap.php';

use Everlog\Core\Auth;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use Everlog\Services\HabitService;

$userId = Auth::requireUserId();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$service = new HabitService();

if ($method === 'GET') {
    $month = $_GET['month'] ?? gmdate('Y-m');
    Response::success($service->getHabitsForMonth($userId, $month));
}

Auth::verifyCsrf();
$body = Response::getJsonBody();
$action = $_GET['action'] ?? ($body['action'] ?? 'create');

if ($method !== 'POST' && $method !== 'PUT') {
    Response::error('Method not allowed.', 405);
}

switch ($action) {
    case 'create':
        Response::success(['habit' => $service->createHabit($userId, $body)], 201);
        break;
    case 'update':
        $habitId = Validator::positiveInt($body['id'] ?? null);
        if (!$habitId) Response::error('Valid habit id is required.', 422);
        Response::success(['habit' => $service->updateHabit($userId, $habitId, $body)]);
        break;
    case 'log':
        $habitId = Validator::positiveInt($body['habit_id'] ?? null);
        if (!$habitId) Response::error('Valid habit_id is required.', 422);
        Response::success(['log' => $service->logHabit($userId, $habitId, $body)]);
        break;
    default:
        Response::error('Unknown habit action.', 400);
}

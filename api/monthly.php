<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Bootstrap.php';

use Everlog\Core\Auth;
use Everlog\Core\Response;
use Everlog\Services\JournalService;

$userId = Auth::requireUserId();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$service = new JournalService();

if ($method === 'GET') {
    $month = $_GET['month'] ?? gmdate('Y-m');
    Response::success($service->getMonthlyPage($userId, $month));
}

Auth::verifyCsrf();
$body = Response::getJsonBody();
$action = $_GET['action'] ?? ($body['action'] ?? '');

if ($method === 'POST' && $action === 'save_reflection') {
    $month = (string)($body['month'] ?? gmdate('Y-m'));
    Response::success(['reflection' => $service->saveReflection($userId, $month, $body)]);
}

Response::error('Invalid request.', 400);

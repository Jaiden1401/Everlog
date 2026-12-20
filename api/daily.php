<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Bootstrap.php';

use Everlog\Core\Auth;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use Everlog\Services\JournalService;

$userId = Auth::requireUserId();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$service = new JournalService();

if ($method === 'GET') {
    $date = $_GET['date'] ?? gmdate('Y-m-d');
    Response::success($service->getDailyPage($userId, $date));
}

Auth::verifyCsrf();
$body = Response::getJsonBody();
$action = $_GET['action'] ?? ($body['action'] ?? '');

if ($method === 'POST') {
    if ($action === 'create_entry') {
        $body['scope'] = $body['scope'] ?? 'daily';
        Response::success(['entry' => $service->createEntry($userId, $body)], 201);
    }
    if ($action === 'update_entry') {
        $id = Validator::positiveInt($body['id'] ?? null);
        if (!$id) Response::error('Valid entry id is required.', 422);
        Response::success(['entry' => $service->updateEntry($userId, $id, $body)]);
    }
    if ($action === 'delete_entry') {
        $id = Validator::positiveInt($body['id'] ?? null);
        if (!$id) Response::error('Valid entry id is required.', 422);
        $service->deleteEntry($userId, $id);
        Response::success(['message' => 'Entry deleted.']);
    }
}

Response::error('Invalid request.', 400);

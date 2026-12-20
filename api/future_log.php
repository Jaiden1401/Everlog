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
    $year = isset($_GET['year']) ? (int)$_GET['year'] : (int)gmdate('Y');
    Response::success(['year' => $year, 'events' => $service->getFutureLog($userId, $year)]);
}

Auth::verifyCsrf();
$body = Response::getJsonBody();
$action = $_GET['action'] ?? ($body['action'] ?? 'create_entry');

if ($method === 'POST') {
    if ($action === 'create_entry') {
        $body['scope'] = 'future_log';
        $body['entry_type'] = 'event';
        $body['is_significant'] = 1;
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
        Response::success(['message' => 'Event removed.']);
    }
}

Response::error('Invalid request.', 400);

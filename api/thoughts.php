<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Bootstrap.php';

use Everlog\Core\Auth;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use Everlog\Services\ThoughtService;

$userId = Auth::requireUserId();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$service = new ThoughtService();

if ($method === 'GET') {
    $q = $_GET['q'] ?? null;
    $tag = $_GET['tag'] ?? null;
    $pinnedOnly = !empty($_GET['pinned']);
    Response::success([
        'thoughts' => $service->listThoughts($userId, $q, $tag, $pinnedOnly),
        'tags'     => $service->listTags($userId),
    ]);
}

Auth::verifyCsrf();
$body = Response::getJsonBody();
$action = $_GET['action'] ?? ($body['action'] ?? 'create');

if ($method !== 'POST') {
    Response::error('Method not allowed.', 405);
}

switch ($action) {
    case 'create':
        Response::success(['thought' => $service->createThought($userId, $body)], 201);
        break;
    case 'toggle_pin':
        $id = Validator::positiveInt($body['id'] ?? null);
        if (!$id) Response::error('Valid thought id is required.', 422);
        Response::success(['thought' => $service->togglePin($userId, $id)]);
        break;
    case 'delete':
        $id = Validator::positiveInt($body['id'] ?? null);
        if (!$id) Response::error('Valid thought id is required.', 422);
        $service->deleteThought($userId, $id);
        Response::success(['message' => 'Thought deleted.']);
        break;
    default:
        Response::error('Unknown thought action.', 400);
}

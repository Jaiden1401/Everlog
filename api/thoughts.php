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
    $service = $app->thoughts();

    if ($method === 'GET') {
        if (!empty($_GET['inbox'])) {
            $app->sendSuccess(['thoughts' => $service->listInbox($userId), 'inbox_count' => $service->inboxCount($userId)]);
        }
        $q = $_GET['q'] ?? null;
        $tag = $_GET['tag'] ?? null;
        $pinnedOnly = !empty($_GET['pinned']);
        $app->sendSuccess([
            'thoughts' => $service->listThoughts($userId, $q, $tag, $pinnedOnly),
            'tags'     => $service->listTags($userId),
        ]);
    }

    $app->verifyCsrf();
    $body = $app->getJsonBody();
    $action = $_GET['action'] ?? ($body['action'] ?? 'create');

    if ($method !== 'POST') {
        $app->sendError('Method not allowed.', 405);
    }

    switch ($action) {
        case 'create':
            $app->sendSuccess(['thought' => $service->createThought($userId, $body)], 201);
            break;
        case 'update':
            $id = Validator::positiveInt($body['id'] ?? null);
            if (!$id) $app->sendError('Valid thought id is required.', 422);
            $app->sendSuccess(['thought' => $service->updateThought($userId, $id, $body)]);
            break;
        case 'toggle_pin':
            $id = Validator::positiveInt($body['id'] ?? null);
            if (!$id) $app->sendError('Valid thought id is required.', 422);
            $app->sendSuccess(['thought' => $service->togglePin($userId, $id)]);
            break;
        case 'process':
            $id = Validator::positiveInt($body['id'] ?? null);
            if (!$id) $app->sendError('Valid thought id is required.', 422);
            $app->sendSuccess(['thought' => $service->setProcessed($userId, $id, !isset($body['processed']) || !empty($body['processed']))]);
            break;
        case 'delete':
            $id = Validator::positiveInt($body['id'] ?? null);
            if (!$id) $app->sendError('Valid thought id is required.', 422);
            $service->deleteThought($userId, $id);
            $app->sendSuccess(['message' => 'Thought deleted.']);
            break;
        default:
            $app->sendError('Unknown thought action.', 400);
    }
} catch (\Throwable $e) {
    $app->logError('Thoughts endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

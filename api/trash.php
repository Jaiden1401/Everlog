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
    $service = $app->trash();

    if ($method === 'GET') {
        $app->sendSuccess(['items' => $service->listTrash($userId)]);
    }

    $app->verifyCsrf();
    $body = $app->getJsonBody();
    $action = $_GET['action'] ?? ($body['action'] ?? '');

    if ($method !== 'POST') {
        $app->sendError('Method not allowed.', 405);
    }

    $type = (string)($body['type'] ?? '');
    $id = Validator::positiveInt($body['id'] ?? null);

    switch ($action) {
        case 'delete':
            if (!$id) $app->sendError('Valid id is required.', 422);
            $app->sendSuccess($service->softDelete($userId, $type, $id));
            break;
        case 'restore':
            if (!$id) $app->sendError('Valid id is required.', 422);
            $app->sendSuccess($service->restore($userId, $type, $id));
            break;
        case 'purge':
            if (!$id) $app->sendError('Valid id is required.', 422);
            $service->purge($userId, $type, $id);
            $app->sendSuccess(['message' => 'Permanently deleted.']);
            break;
        case 'empty':
            $app->sendSuccess(['purged' => $service->emptyTrash($userId)]);
            break;
        default:
            $app->sendError('Unknown trash action.', 400);
    }
} catch (\Throwable $e) {
    $app->logError('Trash endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

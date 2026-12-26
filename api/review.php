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
    $service = $app->reviews();

    if ($method === 'GET') {
        if (($_GET['action'] ?? '') === 'status') {
            $app->sendSuccess($service->status($userId));
        }
        $kind = (string)($_GET['kind'] ?? 'weekly');
        $default = $kind === 'monthly' ? \Everlog\Core\Clock::month() : \Everlog\Core\Clock::today();
        $app->sendSuccess($service->getReview($userId, $kind, (string)($_GET['key'] ?? $default)));
    }

    $app->verifyCsrf();
    $body = $app->getJsonBody();
    if (($body['action'] ?? '') === 'finish') {
        $app->sendSuccess($service->finish(
            $userId,
            (string)($body['kind'] ?? ''),
            (string)($body['key'] ?? ''),
            (string)($body['status'] ?? 'done'),
            $body['note'] ?? null
        ));
    }
    $app->sendError('Invalid request.', 400);
} catch (\Throwable $e) {
    $app->logError('Review endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

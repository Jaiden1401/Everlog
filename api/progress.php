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
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        $app->sendError('Method not allowed.', 405);
    }
    if (($_GET['action'] ?? '') === 'reflections') {
        $app->sendSuccess(['months' => $app->progress()->reflections($userId)]);
    }
    if (($_GET['action'] ?? '') === 'year') {
        $year = (int)($_GET['year'] ?? Everlog\Core\Clock::year());
        $app->sendSuccess($app->journal()->getYearHighlights($userId, $year));
    }
    $app->sendSuccess($app->progress()->overview($userId));
} catch (\Throwable $e) {
    $app->logError('Progress endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

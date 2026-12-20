<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Bootstrap.php';

use Everlog\Core\Auth;
use Everlog\Core\Response;
use Everlog\Services\SettingsService;

$userId = Auth::requireUserId();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$service = new SettingsService();

if ($method === 'GET') {
    Response::success(['settings' => $service->getSettings($userId)]);
}

Auth::verifyCsrf();
$body = Response::getJsonBody();
$action = $_GET['action'] ?? ($body['action'] ?? 'update');

if ($method === 'POST' || $method === 'PUT') {
    if ($action === 'password') {
        $service->changePassword($userId, $body);
        Response::success(['message' => 'Password updated successfully.']);
    }
    $updated = $service->updateSettings($userId, $body);
    Response::success(['settings' => $updated, 'message' => 'Settings saved.']);
}

Response::error('Method not allowed.', 405);

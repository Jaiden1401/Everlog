<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Bootstrap.php';

use Everlog\Core\Auth;
use Everlog\Core\Response;
use Everlog\Services\AuthService;

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';
$service = new AuthService();

if ($method === 'GET' && $action === 'session') {
    Response::success($service->getSessionInfo());
}

Auth::verifyCsrf();
$body = Response::getJsonBody();
if ($action === '' && isset($body['action'])) {
    $action = (string)$body['action'];
}

if ($method !== 'POST') {
    Response::error('Method not allowed.', 405);
}

switch ($action) {
    case 'register':
        Response::success($service->register($body), 201);
        break;
    case 'login':
        Response::success($service->login($body));
        break;
    case 'logout':
        Response::success($service->logout());
        break;
    default:
        Response::error('Unknown auth action.', 400);
}

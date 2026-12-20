<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Bootstrap.php';

use Everlog\Core\Auth;
use Everlog\Core\Response;
use Everlog\Services\ArchiveService;

$userId = Auth::requireUserId();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET') {
    Response::error('Method not allowed.', 405);
}

$service = new ArchiveService();
$q = $_GET['q'] ?? null;

if ($q !== null && trim($q) !== '') {
    Response::success(['results' => $service->search($userId, $q)]);
}

Response::success($service->getArchiveIndex($userId));

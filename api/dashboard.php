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

include_once '../config/database.php';
include_once '../class/everlog.php';

use Everlog\Core\Validator;

$database = new Database();
$db = $database->getConnection();
if (!$db) {
    http_response_code(500);
    echo json_encode(["success" => false, "message" => $database->error ?: "Database connection failed."]);
    exit();
}

$app = new Everlog($db);

try {
    $userId = $app->requireUserId();
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        $app->sendError('Method not allowed.', 405);
    }

    $date = $_GET['date'] ?? gmdate('Y-m-d');
    if (!Validator::isValidDate($date)) {
        $date = gmdate('Y-m-d');
    }
    $month = substr($date, 0, 7);

    $todayTasks = $app->tasks()->getDailyOccurrences($userId, $date);
    $monthlyPage = $app->journal()->getMonthlyPage($userId, $month);
    $habitsMonth = $app->habits()->getHabitsForMonth($userId, $month);

    $activeHabits = array_values(array_filter(
        $habitsMonth['habits'],
        fn(array $h) => $h['status'] === 'active'
    ));

    $allGoals = $app->goals()->listGoals($userId);
    $selectedGoals = array_slice(array_values(array_filter(
        $allGoals,
        fn(array $g) => in_array($g['status'], ['in_progress', 'not_started'], true)
            && ($g['goal_type'] === 'long_term' || ($g['goal_type'] === 'annual' && (int)$g['target_year'] === (int)substr($date, 0, 4)))
    )), 0, 5);

    $upcomingEvents = $app->getUpcomingEvents($userId, $date, $month);
    $thoughts = $app->thoughts()->listThoughts($userId, null, null, false);
    $featuredThought = $thoughts[0] ?? null;

    $app->sendSuccess([
        'date'             => $date,
        'month'            => $month,
        'today_tasks'      => $todayTasks,
        'monthly'          => [
            'goals'            => $monthlyPage['goals'],
            'open_tasks'       => array_values(array_filter($monthlyPage['tasks'], fn($t) => $t['occurrence_status'] === 'open')),
            'all_tasks_count'  => count($monthlyPage['tasks']),
            'done_tasks_count' => count(array_filter($monthlyPage['tasks'], fn($t) => $t['occurrence_status'] === 'completed')),
            'events'           => array_slice($monthlyPage['events'], 0, 5),
        ],
        'habits'           => $activeHabits,
        'goals'            => $selectedGoals,
        'upcoming_events'  => $upcomingEvents,
        'featured_thought' => $featuredThought,
    ]);
} catch (\Throwable $e) {
    $app->logError('Dashboard endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

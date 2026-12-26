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

    $date = $_GET['date'] ?? \Everlog\Core\Clock::today();
    if (!Validator::isValidDate($date)) {
        $date = \Everlog\Core\Clock::today();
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
    // Resurface something: favourites first, otherwise anything; the pick is steady for the whole day.
    $pool = array_values(array_filter($thoughts, fn($t) => !empty($t['is_pinned'])));
    if (!$pool) {
        $pool = $thoughts;
    }
    $featuredThought = $pool ? $pool[abs(crc32($date)) % count($pool)] : null;
    $overdueCount = $app->tasks()->countOverdue($userId);
    $inboxCount = $app->thoughts()->inboxCount($userId);
    $onThisDay = $app->search()->onThisDay($userId, $date, 5);

    $app->sendSuccess([
        'date'             => $date,
        'month'            => $month,
        'today_tasks'      => $todayTasks,
        'monthly'          => [
            'goals'            => $monthlyPage['goals'],
            'open_tasks'       => array_values(array_filter($monthlyPage['tasks'], fn($t) => $t['occurrence_status'] === 'open')),
            'all_tasks_count'  => count(array_filter($monthlyPage['tasks'], fn($t) => $t['occurrence_status'] !== 'cancelled')),
            'done_tasks_count' => count(array_filter($monthlyPage['tasks'], fn($t) => $t['occurrence_status'] === 'completed')),
            'events'           => array_slice($monthlyPage['events'], 0, 5),
        ],
        'habits'           => $activeHabits,
        'goals'            => $selectedGoals,
        'upcoming_events'  => $upcomingEvents,
        'featured_thought' => $featuredThought,
        'inbox_count'      => $inboxCount,
        'overdue_count'    => $overdueCount,
        'on_this_day'      => $onThisDay,
        'reviews'          => $app->reviews()->status($userId),
        'mood'             => $app->journal()->getMood($userId, $date),
    ]);
} catch (\Throwable $e) {
    $app->logError('Dashboard endpoint error: ' . $e->getMessage(), [
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ]);
    $app->sendError($e->getMessage() ?: 'Server error.', 500);
}
?>

<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/src/Core/Bootstrap.php';

use Everlog\Core\Auth;
use Everlog\Core\Database;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use Everlog\Services\GoalService;
use Everlog\Services\HabitService;
use Everlog\Services\JournalService;
use Everlog\Services\TaskService;
use Everlog\Services\ThoughtService;

$userId = Auth::requireUserId();
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    Response::error('Method not allowed.', 405);
}

$date = $_GET['date'] ?? gmdate('Y-m-d');
if (!Validator::isValidDate($date)) {
    $date = gmdate('Y-m-d');
}
$month = substr($date, 0, 7);

$taskService = new TaskService();
$journalService = new JournalService();
$habitService = new HabitService();
$goalService = new GoalService();
$thoughtService = new ThoughtService();

$todayTasks = $taskService->getDailyOccurrences($userId, $date);
$monthlyPage = $journalService->getMonthlyPage($userId, $month);
$habitsMonth = $habitService->getHabitsForMonth($userId, $month);

// Active habits only for dashboard
$activeHabits = array_values(array_filter(
    $habitsMonth['habits'],
    fn(array $h) => $h['status'] === 'active'
));

// Selection of active goals (long-term + current annual)
$allGoals = $goalService->listGoals($userId);
$selectedGoals = array_slice(array_values(array_filter(
    $allGoals,
    fn(array $g) => in_array($g['status'], ['in_progress', 'not_started'], true)
        && ($g['goal_type'] === 'long_term' || ($g['goal_type'] === 'annual' && (int)$g['target_year'] === (int)substr($date, 0, 4)))
)), 0, 5);

// Upcoming future-log events from today onwards
$db = Database::getConnection();
$upStmt = $db->prepare(
    'SELECT id, entry_date, entry_month, title, scope
     FROM journal_entries
     WHERE user_id = :uid AND entry_type = "event" AND (entry_date >= :today OR (entry_date IS NULL AND entry_month >= :mo))
     ORDER BY COALESCE(entry_date, CONCAT(entry_month, "-01")) ASC
     LIMIT 6'
);
$upStmt->execute([':uid' => $userId, ':today' => $date, ':mo' => $month]);
$upcomingEvents = $upStmt->fetchAll();

// Pinned or most recent quick thought
$thoughts = $thoughtService->listThoughts($userId, null, null, false);
$featuredThought = $thoughts[0] ?? null;

Response::success([
    'date'             => $date,
    'month'            => $month,
    'today_tasks'      => $todayTasks,
    'monthly'          => [
        'goals'      => $monthlyPage['goals'],
        'open_tasks' => array_values(array_filter($monthlyPage['tasks'], fn($t) => $t['occurrence_status'] === 'open')),
        'all_tasks_count' => count($monthlyPage['tasks']),
        'done_tasks_count' => count(array_filter($monthlyPage['tasks'], fn($t) => $t['occurrence_status'] === 'completed')),
        'events'     => array_slice($monthlyPage['events'], 0, 5),
    ],
    'habits'           => $activeHabits,
    'goals'            => $selectedGoals,
    'upcoming_events'  => $upcomingEvents,
    'featured_thought' => $featuredThought,
]);

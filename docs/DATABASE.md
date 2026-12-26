# Everlog Database & Authentication Documentation

## Database Schema (`everlog`)

| Table | Purpose |
| :--- | :--- |
| `users` | Authenticated user accounts (`email`, `password_hash`, `display_name`, `timezone`). |
| `user_settings` | Per-user preferences (`accent_color`, `week_start_day`, `default_view`). |
| `recurrence_rules` | Schedules (`daily`, `weekly`, `monthly`, `yearly`, `custom`) with `active`/`paused`/`stopped` status. |
| `tasks` | Master task identity (`title`, `notes`, `priority`, `origin_type`, `origin_date`, `origin_month`, `due_date`, `status`, `completed_at`). |
| `task_occurrences` | Links a task to a `daily` date or `monthly` list (`open`, `completed`, `migrated`, `migrated_to_occurrence_id`). Prevents duplication between monthly and daily pages. |
| `task_history` | Append-only audit log (`created`, `assigned`, `scheduled`, `migrated`, `completed`, `reopened`, `edited`). |
| `journal_entries` | Events (`○`) and Notes (`–`) for `daily`, `monthly`, and `future_log` scopes. Future log events surface automatically in their target month. |
| `monthly_reflections` | Saved 5-question monthly review per `YYYY-MM`. |
| `goals` | `long_term`, `annual`, and `monthly` goals with status and progress percentage. |
| `goal_milestones` | Checklist milestones attached to a goal. |
| `goal_updates` | Append-only history of goal progress, status changes, notes, and milestone completions. |
| `habits` | Habit definitions (`binary`, `frequency`, `quantity`, `reduce`), `permanent` vs `month_specific` scope, and `active`/`paused`/`archived` status. |
| `habit_logs` | Daily habit records (`completed`, `missed`, `relapse`, `partial`, `measured_value`, `note`), preserved across habit edits/archival. |
| `thoughts` | Quick thoughts with optional title, category, pinning, and `captured_at`. |
| `tags` / `thought_tags` | User-scoped tags for filtering quick thoughts. |
| `habit_versions` | Snapshot of a habit's previous name/kind/target each time its configuration is edited (`valid_until` = the day it changed). |
| `goal_months` | Assigns one goal to one or more months (used from Phase 3). |
| `schema_migrations` | Which files in `database/migrations/` have been applied. |

## Authentication & Security
- **Password Hashing**: `password_hash($password, PASSWORD_DEFAULT)` and `password_verify()`.
- **Sessions**: Server-side PHP sessions (`EVERLOG_SESSID`) with `HttpOnly`, `SameSite=Lax`, `use_strict_mode=1`, `Secure` on HTTPS, and `session_regenerate_id(true)` on login.
- **CSRF Protection**: `X-CSRF-Token` header verified via `hash_equals()` on all `POST`/`PUT`/`DELETE` requests.
- **Ownership**: Every endpoint calls `Auth::requireUserId()` from `$_SESSION['user_id']` and scopes all SQL queries with `user_id = :uid`.
- **SQL Injection & XSS**: Prepared PDO statements with emulated prepares disabled (`ATTR_EMULATE_PREPARES => false`), and HTML escaping (`escapeHtml()`) on frontend rendering.

## Soft delete
`tasks`, `goals`, `goal_milestones`, `habits`, `journal_entries`, `thoughts` and `recurrence_rules` have a nullable `deleted_at`. Deleting sets it; every read filters `deleted_at IS NULL`; restoring clears it. Nothing is removed until the item is purged from the Trash. Habit day records (`habit_logs`) are only removed by an explicit "clear this day", or when their habit is purged.

## Columns reserved for later phases (added by migration 001)
`journal_entries.end_date` (future-log date ranges), `goals.habit_id` / `goals.progress_mode` (goal progress from a habit), `recurrence_rules.target` (`daily_page` or `monthly_list`).

## Phase 2 (migration 002)
`day_headlines (user_id, day, entry_id)` stores which event the monthly calendar shows on a given day when several fall on it. Event date ranges use `journal_entries.end_date` (added in 001). Recurring tasks that live on the monthly list use `recurrence_rules.target = 'monthly_list'` with an optional due day in `day_of_month`; each generated month is a normal `tasks` row linked to its rule through `recurrence_rule_id`.

## Phase 3 (no new migration)
Uses columns/tables from 001: `goal_months (goal_id, month_key)` assigns a goal to months, and `goals.habit_id` + `goals.progress_mode` ('manual' | 'habit') link a goal to a habit. Habit-mode progress is never stored; `HabitProgress` recalculates it from `habit_logs` on every read, so backfilling or correcting a day updates the goal immediately. `goals.progress_pct` keeps its last manual value and is overridden in API responses while the goal is habit-linked.

## Phase 4 (migration 003)
`thoughts.processed_at` is NULL while a thought sits in the Inbox. Existing thoughts are marked processed by the migration. Hashtags are not stored: they are parsed from text at search time. The paper/dark appearance is a per-device setting kept in the browser, not the database.

## Migration 004 (habit icons)
`habits.icon` holds an emoji or a line-icon name (`bi-moon-stars`); `habits.color` a hex colour. Both are optional; a habit without them shows a coloured initial.

## Migration 005 (cancel)
`task_occurrences.status` gains `cancelled`; `journal_entries.cancelled_at` marks a cancelled event or note.

## Migration 006: reviews, repeats, times, mood
- `tasks.due_time` and `journal_entries.entry_time` (optional `TIME`).
- `journal_entries.repeat_rule` (`none|weekly|monthly|yearly`). Only the first occurrence is a row; the others are calculated. `entry_skips (entry_id, day)` records single repeats that were cancelled.
- `day_moods (user_id, day, mood 1-5, note)`.
- `review_log (user_id, kind weekly|monthly, period_key, status done|skipped, note)`, unique per user, kind and period.

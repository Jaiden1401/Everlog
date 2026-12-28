# Everlog API Reference

All endpoints return JSON (`{ "success": true|false, ... }`) with standard HTTP status codes (`200`, `201`, `400`, `401`, `403`, `404`, `422`, `500`).
All mutating (`POST`/`PUT`) requests require a valid session cookie and `X-CSRF-Token` header.

## Endpoints

- **`api/auth.php`**
  - `GET ?action=session` — Returns session status, user info, settings, and `csrf_token`.
  - `POST` (`action`: `register` | `login` | `logout`) — Account registration, login, and logout.
- **`api/dashboard.php`**
  - `GET ?date=YYYY-MM-DD` — Returns today's tasks (sorted High → Medium → Low), monthly overview, active habits, selected goals, upcoming events, and featured thought.
- **`api/daily.php`**
  - `GET ?date=YYYY-MM-DD` — Returns daily tasks, events/notes, and unscheduled monthly tasks.
  - `POST` (`action`: `create_entry` | `update_entry` | `delete_entry`) — Manage daily events/notes.
- **`api/monthly.php`**
  - `GET ?month=YYYY-MM` — Returns monthly tasks, calendar events (including Future Log events), active daily dates, monthly goals, and reflection.
  - `POST` (`action`: `save_reflection`) — Upserts the 5-question monthly reflection.
- **`api/future_log.php`**
  - `GET ?year=YYYY` — Returns Future Log events for the year.
  - `POST` (`action`: `create_entry` | `update_entry` | `delete_entry`) — Manage Future Log events.
- **`api/tasks.php`**
  - `GET ?action=history&task_id=ID` — Returns task details, all occurrences, and `task_history`.
  - `GET ?action=recurrences` — Lists recurring task rules.
  - `POST` (`action`: `create` | `toggle` | `migrate` (`occurrence_id` plus `to_date` **or** `to_month`) | `schedule_monthly` | `update` (title, notes, priority, `due_date`) | `make_recurring` (`task_id`, `frequency` monthly/yearly, `interval_value`, optional `due_day`) | `create_recurrence` (`target`: `daily_page` or `monthly_list`) | `update_recurrence` | `recurrence_status`).
- **`api/goals.php`**
  - `GET` (optional `id`, `goal_type`, `year`, `month`) — Lists goals or returns a single goal with milestones and `goal_updates`.
  - `POST` (`action`: `create` | `update` (incl. `target_year`, `target_month`, `target_date`, `target_timeframe`) | `add_milestone` | `update_milestone` | `toggle_milestone`).
- **`api/habits.php`**
  - `GET ?month=YYYY-MM` — Returns habits active for the month with daily logs and all-time stats.
  - `POST` (`action`: `create` | `update` (name, description, kind, target, unit, period, scope, dates, status) | `log` (today or any past `log_date`; future dates are rejected) | `clear_log`).
- **`api/thoughts.php`**
  - `GET` (optional `q`, `tag`, `pinned=1`) — Lists thoughts and tags.
  - `POST` (`action`: `create` | `update` | `toggle_pin` | `delete` (soft delete)).
- **`api/archive.php`**
  - `GET` — Returns archive year/month index, or global search results when `?q=...` is passed.
- **`api/settings.php`**
  - `GET` — Returns user preferences.
  - `POST` (`action`: `update` | `password`) — Updates preferences or changes password.

- **`api/trash.php`** — Soft delete, restore and permanent delete for every user-deletable item.
  - `GET` — Lists everything in the trash (`type`, `id`, `label`, `detail`, `deleted_at`).
  - `POST` `{ action: "delete" | "restore" | "purge", type, id }` where `type` is one of `task`, `goal`, `milestone`, `habit`, `entry`, `thought`, `recurrence`. `purge` only works on items already in the trash.
  - `POST` `{ action: "empty" }` — Permanently removes everything in the trash.

### Dates and timezones
"Today" and "this month" are evaluated on the server in the signed-in user's timezone (Settings). Stored timestamps such as `completed_at` remain UTC.

### Phase 2 additions
- **Event date ranges:** `daily.php` / `future_log.php` `create_entry` and `update_entry` accept `end_date` (on or after the start date). A range shows on every day it covers, in every month it touches. `GET daily.php` returns entries that start on, or span, the requested day.
- **`api/monthly.php`**
  - `GET` now also returns `headlines` (`{ "YYYY-MM-DD": entry_id }`) and every event overlapping the month.
  - `POST action=set_headline` `{ date, entry_id }` — chooses which entry the calendar shows on a day with several.
- **`api/future_log.php` `GET`** also returns `tasks`: open monthly-list tasks planned for months after the current one.
- **Migrating to a month:** `tasks.php action=migrate` with `to_month=YYYY-MM` moves the entry to that month's task list (months ahead appear in the Future Log). The original is kept, marked migrated and linked.
- **Recurring monthly-list tasks** are generated when their month is opened (up to two months ahead). Each month is its own task with its own completion; a month you delete is not recreated.

### Phase 3 additions
- `goals.php`: goals now carry `months` (focus months from `goal_months`), `habit_id`, `progress_mode` and, when linked, `habit_progress` (`pct`, `done`, `eligible`, `unit`, `from`, `to`; `trend` per month on the single-goal GET). In habit mode `progress_pct` is computed from the habit's logs and manual input is ignored.
- `goals.php` create/update accept `habit_id` (null unlinks) and `months` (array of `YYYY-MM`; replaces the set).
- `goals.php` actions `set_months`, `add_month`, `remove_month` (`goal_id`, `months` / `month`). `GET ?scope_month=YYYY-MM` returns monthly goals for that month plus goals assigned to it.
- `monthly.php` `goals` is now that same month-scoped, decorated list.
- `habits.php`: `GET ?action=list` (all live habits, for pickers); `GET ?action=history&habit_id=` (up to 12 months of completed/partial/missed/relapse/pct plus all-time totals); month GET adds `linked_goals` per habit.

### Phase 4 additions
- `search.php?q=` searches tasks, events/notes, thoughts, goals and habits (min 2 characters). `#tag` matches `#hashtags` written in any text plus thought tags. `search.php?action=on_this_day` returns past years' entries, completed tasks and thoughts for today's date.
- `progress.php` (GET): 12-month habit series, goal counts / active goals with progress history / completed goals, and monthly activity totals.
- `thoughts.php?inbox=1` lists unfiled thoughts; action `process` (`id`, `processed`) files or un-files one. `dashboard.php` adds `inbox_count` and `on_this_day`.

### Design pass
- `habits.php` create/update accept `icon` (emoji or `bi-…`) and `color` (`#rrggbb`); habits in every response carry both. `dashboard.php` now picks the featured thought from favourites (otherwise any), steady for the day.

### Open tasks
- `tasks.php?action=open` returns every open task (daily and monthly occurrences, a monthly task with an open booked day appears once, as that day) plus `overdue_count`. `dashboard.php` also returns `overdue_count`.

### Cancelling
- `tasks.php` actions `cancel` / `reinstate` (`occurrence_id`): the task keeps its history, shows struck through, and drops out of open/overdue lists. Occurrence status gains `cancelled`.
- `daily.php` actions `cancel_entry` / `reinstate_entry` (`id`) for events and notes; entries carry `cancelled_at`.

### Reviews, repeats, times, mood
- `review.php`: `GET ?action=status` → `{weekly:{due,key}, monthly:{due,key}}` (weekly is due on Sunday/Monday, monthly on the last day and the first three days of the next, until finished or skipped). `GET ?kind=weekly&key=YYYY-MM-DD` (the week ending that day) or `?kind=monthly&key=YYYY-MM` returns what was done, what is still open, events, habits, moods, goals and (monthly) the reflection. `POST {action:'finish', kind, key, status:'done'|'skipped', note}`. `dashboard.php` also returns `reviews` and `mood`.
- Events: `create_entry` / `update_entry` accept `entry_time` (`HH:MM`) and `repeat_rule` (`none|weekly|monthly|yearly`; single-day events only). Only the first occurrence is stored; later ones are expanded server-side (`RepeatService`) into `daily.php`, `monthly.php`, `progress.php?action=year`, `dashboard.php` upcoming events and reviews, each with `series_start`. `cancel_entry` / `reinstate_entry` accept `day` to cancel a single repeat (stored in `entry_skips`).
- Tasks: `create` / `update` accept `due_time`; `due_time` comes back on daily, open and monthly lists.
- Mood: `daily.php` returns `mood` (`{mood 1-5, note}`); `POST {action:'set_mood', date, mood|null, note}`. `progress.php?action=year&year=` returns `events`, `headlines` and `moods` for the whole year; `progress.php?action=reflections` returns every month with a written reflection.
- `habits.php?action=year_logs&habit_id=&year=` returns `{days: {date: status}}` for the year grid.
- `tasks.php` action `unschedule` (`occurrence_id`) takes a monthly-list task off a day; `goals.php` progress follows milestones when a goal has some (no habit).
- `settings.php`: `week_start_day` is now 0 (Sunday) to 6 (Saturday). Weekly reviews use fixed weeks that follow it; a review is keyed by the last day of its week, so the same week always finds its saved note.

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
  - `POST` (`action`: `create` | `toggle` | `migrate` | `schedule_monthly` | `update` | `create_recurrence` | `recurrence_status`).
- **`api/goals.php`**
  - `GET` (optional `id`, `goal_type`, `year`, `month`) — Lists goals or returns a single goal with milestones and `goal_updates`.
  - `POST` (`action`: `create` | `update` | `add_milestone` | `toggle_milestone`).
- **`api/habits.php`**
  - `GET ?month=YYYY-MM` — Returns habits active for the month with daily logs and all-time stats.
  - `POST` (`action`: `create` | `update` | `log`).
- **`api/thoughts.php`**
  - `GET` (optional `q`, `tag`, `pinned=1`) — Lists thoughts and tags.
  - `POST` (`action`: `create` | `toggle_pin` | `delete`).
- **`api/archive.php`**
  - `GET` — Returns archive year/month index, or global search results when `?q=...` is passed.
- **`api/settings.php`**
  - `GET` — Returns user preferences.
  - `POST` (`action`: `update` | `password`) — Updates preferences or changes password.

-- Everlog Digital Bullet Journal Database Schema
-- Compatible with MySQL 5.7+ / 8.0+ on Oracle Linux

CREATE DATABASE IF NOT EXISTS `everlog`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `everlog`;

-- ---------------------------------------------------------------------------
-- 1. Users & Settings
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `email` VARCHAR(255) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `display_name` VARCHAR(100) NULL DEFAULT NULL,
  `timezone` VARCHAR(64) NOT NULL DEFAULT 'UTC',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_users_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_settings` (
  `user_id` INT UNSIGNED NOT NULL,
  `accent_color` VARCHAR(32) NOT NULL DEFAULT 'sage',
  `week_start_day` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `default_view` VARCHAR(32) NOT NULL DEFAULT 'dashboard',
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_user_settings_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 2. Recurrence Rules, Tasks, Occurrences & Migration History
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `recurrence_rules` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `title` VARCHAR(500) NOT NULL,
  `notes` TEXT NULL,
  `priority` ENUM('high', 'medium', 'low') NOT NULL DEFAULT 'medium',
  `frequency` ENUM('daily', 'weekly', 'monthly', 'yearly', 'custom') NOT NULL,
  `interval_value` SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  `days_of_week` VARCHAR(32) NULL DEFAULT NULL,
  `day_of_month` TINYINT UNSIGNED NULL DEFAULT NULL,
  `target` ENUM('daily_page', 'monthly_list') NOT NULL DEFAULT 'daily_page',
  `start_date` DATE NOT NULL,
  `end_date` DATE NULL DEFAULT NULL,
  `status` ENUM('active', 'paused', 'stopped') NOT NULL DEFAULT 'active',
  `last_generated_date` DATE NULL DEFAULT NULL,
  `deleted_at` DATETIME NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_recurrence_user_status` (`user_id`, `status`),
  CONSTRAINT `fk_recurrence_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tasks` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `title` VARCHAR(500) NOT NULL,
  `notes` TEXT NULL,
  `priority` ENUM('high', 'medium', 'low') NOT NULL DEFAULT 'medium',
  `sort_order` INT NOT NULL DEFAULT 0,
  `origin_type` ENUM('daily', 'monthly', 'recurring', 'quick_add') NOT NULL DEFAULT 'daily',
  `origin_date` DATE NULL DEFAULT NULL,
  `origin_month` CHAR(7) NULL DEFAULT NULL,
  `due_date` DATE NULL DEFAULT NULL,
  `due_time` TIME NULL DEFAULT NULL,
  `recurrence_rule_id` INT UNSIGNED NULL DEFAULT NULL,
  `status` ENUM('open', 'completed', 'cancelled') NOT NULL DEFAULT 'open',
  `completed_at` DATETIME NULL DEFAULT NULL,
  `archived_at` DATETIME NULL DEFAULT NULL,
  `deleted_at` DATETIME NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_tasks_user_status_prio` (`user_id`, `status`, `priority`),
  KEY `idx_tasks_user_origin_month` (`user_id`, `origin_month`),
  KEY `idx_tasks_user_due_date` (`user_id`, `due_date`),
  CONSTRAINT `fk_tasks_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tasks_recurrence`
    FOREIGN KEY (`recurrence_rule_id`) REFERENCES `recurrence_rules` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `task_occurrences` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `task_id` INT UNSIGNED NOT NULL,
  `occurrence_type` ENUM('daily', 'monthly') NOT NULL DEFAULT 'daily',
  `occurrence_date` DATE NULL DEFAULT NULL,
  `occurrence_month` CHAR(7) NULL DEFAULT NULL,
  `status` ENUM('open', 'completed', 'migrated', 'cancelled') NOT NULL DEFAULT 'open',
  `migrated_to_occurrence_id` INT UNSIGNED NULL DEFAULT NULL,
  `completed_at` DATETIME NULL DEFAULT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_occ_user_date` (`user_id`, `occurrence_date`, `status`),
  KEY `idx_occ_user_month` (`user_id`, `occurrence_month`, `status`),
  KEY `idx_occ_task` (`task_id`),
  CONSTRAINT `fk_occ_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_occ_task`
    FOREIGN KEY (`task_id`) REFERENCES `tasks` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_occ_migrated_to`
    FOREIGN KEY (`migrated_to_occurrence_id`) REFERENCES `task_occurrences` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `task_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `task_id` INT UNSIGNED NOT NULL,
  `event_type` ENUM('created', 'assigned', 'scheduled', 'migrated', 'completed', 'reopened', 'edited') NOT NULL,
  `from_date` DATE NULL DEFAULT NULL,
  `to_date` DATE NULL DEFAULT NULL,
  `from_section` VARCHAR(50) NULL DEFAULT NULL,
  `to_section` VARCHAR(50) NULL DEFAULT NULL,
  `note` VARCHAR(500) NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_task_history_task` (`task_id`, `created_at`),
  CONSTRAINT `fk_task_history_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_task_history_task`
    FOREIGN KEY (`task_id`) REFERENCES `tasks` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 3. Journal Entries (Events & Notes) and Monthly Reflections
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `journal_entries` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `entry_type` ENUM('event', 'note') NOT NULL,
  `scope` ENUM('daily', 'monthly', 'future_log') NOT NULL,
  `entry_date` DATE NULL DEFAULT NULL,
  `end_date` DATE NULL DEFAULT NULL,
  `entry_time` TIME NULL DEFAULT NULL,
  `repeat_rule` ENUM('none', 'weekly', 'monthly', 'yearly') NOT NULL DEFAULT 'none',
  `entry_month` CHAR(7) NOT NULL,
  `title` VARCHAR(500) NOT NULL,
  `content` TEXT NULL,
  `is_significant` TINYINT(1) NOT NULL DEFAULT 0,
  `cancelled_at` DATETIME NULL DEFAULT NULL,
  `deleted_at` DATETIME NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_journal_user_month_scope` (`user_id`, `entry_month`, `scope`),
  KEY `idx_journal_user_date` (`user_id`, `entry_date`),
  CONSTRAINT `fk_journal_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `monthly_reflections` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `month_key` CHAR(7) NOT NULL,
  `went_well` TEXT NULL,
  `didnt_go_well` TEXT NULL,
  `accomplished` TEXT NULL,
  `learned` TEXT NULL,
  `next_focus` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_reflection_user_month` (`user_id`, `month_key`),
  CONSTRAINT `fk_reflection_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 4. Goals, Milestones & Progress History
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `goals` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `goal_type` ENUM('long_term', 'annual', 'monthly') NOT NULL,
  `target_year` SMALLINT UNSIGNED NULL DEFAULT NULL,
  `target_month` CHAR(7) NULL DEFAULT NULL,
  `parent_goal_id` INT UNSIGNED NULL DEFAULT NULL,
  `habit_id` INT UNSIGNED NULL DEFAULT NULL,
  `title` VARCHAR(255) NOT NULL,
  `description` TEXT NULL,
  `target_date` DATE NULL DEFAULT NULL,
  `target_timeframe` VARCHAR(100) NULL DEFAULT NULL,
  `status` ENUM('not_started', 'in_progress', 'paused', 'completed', 'abandoned') NOT NULL DEFAULT 'not_started',
  `progress_pct` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `progress_mode` ENUM('manual', 'habit') NOT NULL DEFAULT 'manual',
  `completed_at` DATETIME NULL DEFAULT NULL,
  `deleted_at` DATETIME NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_goals_habit` (`habit_id`),
  KEY `idx_goals_user_type_status` (`user_id`, `goal_type`, `status`),
  KEY `idx_goals_user_year` (`user_id`, `target_year`),
  KEY `idx_goals_user_month` (`user_id`, `target_month`),
  CONSTRAINT `fk_goals_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_goals_parent`
    FOREIGN KEY (`parent_goal_id`) REFERENCES `goals` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `goal_milestones` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `goal_id` INT UNSIGNED NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `is_completed` TINYINT(1) NOT NULL DEFAULT 0,
  `completed_at` DATETIME NULL DEFAULT NULL,
  `deleted_at` DATETIME NULL DEFAULT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_milestones_goal` (`goal_id`),
  CONSTRAINT `fk_milestones_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_milestones_goal`
    FOREIGN KEY (`goal_id`) REFERENCES `goals` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `goal_updates` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `goal_id` INT UNSIGNED NOT NULL,
  `update_type` ENUM('created', 'progress', 'status_change', 'note', 'milestone') NOT NULL,
  `previous_status` VARCHAR(32) NULL DEFAULT NULL,
  `new_status` VARCHAR(32) NULL DEFAULT NULL,
  `progress_pct` TINYINT UNSIGNED NULL DEFAULT NULL,
  `note` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_goal_updates_goal` (`goal_id`, `created_at`),
  CONSTRAINT `fk_goal_updates_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_goal_updates_goal`
    FOREIGN KEY (`goal_id`) REFERENCES `goals` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 5. Habits & Historical Habit Logs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `habits` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `icon` VARCHAR(40) NULL DEFAULT NULL,
  `color` CHAR(7) NULL DEFAULT NULL,
  `description` TEXT NULL,
  `habit_type` ENUM('binary', 'frequency', 'quantity', 'reduce') NOT NULL DEFAULT 'binary',
  `target_value` DECIMAL(10, 2) NOT NULL DEFAULT 1.00,
  `target_unit` VARCHAR(50) NULL DEFAULT NULL,
  `frequency_period` ENUM('daily', 'weekly', 'monthly') NOT NULL DEFAULT 'daily',
  `scope` ENUM('permanent', 'month_specific') NOT NULL DEFAULT 'permanent',
  `specific_month` CHAR(7) NULL DEFAULT NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NULL DEFAULT NULL,
  `status` ENUM('active', 'paused', 'archived') NOT NULL DEFAULT 'active',
  `deleted_at` DATETIME NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_habits_user_status` (`user_id`, `status`),
  CONSTRAINT `fk_habits_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `habit_logs` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `habit_id` INT UNSIGNED NOT NULL,
  `log_date` DATE NOT NULL,
  `status` ENUM('completed', 'missed', 'relapse', 'partial') NOT NULL,
  `measured_value` DECIMAL(10, 2) NULL DEFAULT NULL,
  `note` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_habit_log_date` (`habit_id`, `log_date`),
  KEY `idx_habit_logs_user_date` (`user_id`, `log_date`),
  CONSTRAINT `fk_habit_logs_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_habit_logs_habit`
    FOREIGN KEY (`habit_id`) REFERENCES `habits` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 6. Quick Thoughts & Tags
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `thoughts` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `title` VARCHAR(255) NULL DEFAULT NULL,
  `content` TEXT NOT NULL,
  `category` VARCHAR(100) NULL DEFAULT NULL,
  `is_pinned` TINYINT(1) NOT NULL DEFAULT 0,
  `processed_at` DATETIME NULL DEFAULT NULL,
  `deleted_at` DATETIME NULL DEFAULT NULL,
  `captured_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_thoughts_user_pinned` (`user_id`, `is_pinned`, `captured_at`),
  CONSTRAINT `fk_thoughts_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tags` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `name` VARCHAR(64) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_tags_user_name` (`user_id`, `name`),
  CONSTRAINT `fk_tags_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `thought_tags` (
  `thought_id` INT UNSIGNED NOT NULL,
  `tag_id` INT UNSIGNED NOT NULL,
  PRIMARY KEY (`thought_id`, `tag_id`),
  CONSTRAINT `fk_tt_thought`
    FOREIGN KEY (`thought_id`) REFERENCES `thoughts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tt_tag`
    FOREIGN KEY (`tag_id`) REFERENCES `tags` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 7. Added by migration 001 (included here so a fresh install matches)
-- ---------------------------------------------------------------------------
ALTER TABLE `goals`
  ADD CONSTRAINT `fk_goals_habit`
    FOREIGN KEY (`habit_id`) REFERENCES `habits` (`id`) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS `goal_months` (
  `goal_id` INT UNSIGNED NOT NULL,
  `month_key` CHAR(7) NOT NULL,
  `user_id` INT UNSIGNED NOT NULL,
  `note` VARCHAR(500) NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`goal_id`, `month_key`),
  KEY `idx_goal_months_user_month` (`user_id`, `month_key`),
  CONSTRAINT `fk_goal_months_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_goal_months_goal`
    FOREIGN KEY (`goal_id`) REFERENCES `goals` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `habit_versions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `habit_id` INT UNSIGNED NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `habit_type` ENUM('binary', 'frequency', 'quantity', 'reduce') NOT NULL,
  `target_value` DECIMAL(10, 2) NOT NULL,
  `target_unit` VARCHAR(50) NULL DEFAULT NULL,
  `frequency_period` ENUM('daily', 'weekly', 'monthly') NOT NULL,
  `valid_until` DATE NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_habit_versions_habit` (`habit_id`, `valid_until`),
  CONSTRAINT `fk_habit_versions_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_habit_versions_habit`
    FOREIGN KEY (`habit_id`) REFERENCES `habits` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `name` VARCHAR(190) NOT NULL,
  `applied_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `day_headlines` (
  `user_id` INT UNSIGNED NOT NULL,
  `day` DATE NOT NULL,
  `entry_id` INT UNSIGNED NOT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`, `day`),
  KEY `idx_day_headlines_entry` (`entry_id`),
  CONSTRAINT `fk_day_headlines_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_day_headlines_entry`
    FOREIGN KEY (`entry_id`) REFERENCES `journal_entries` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Repeating events, day mood and reviews (migration 006)
CREATE TABLE IF NOT EXISTS `entry_skips` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `entry_id` INT UNSIGNED NOT NULL,
  `day` DATE NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_entry_skip` (`entry_id`, `day`),
  CONSTRAINT `fk_skip_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_skip_entry` FOREIGN KEY (`entry_id`) REFERENCES `journal_entries` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `day_moods` (
  `user_id` INT UNSIGNED NOT NULL,
  `day` DATE NOT NULL,
  `mood` TINYINT UNSIGNED NOT NULL,
  `note` VARCHAR(255) NULL DEFAULT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`, `day`),
  CONSTRAINT `fk_mood_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `review_log` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `kind` ENUM('weekly', 'monthly') NOT NULL,
  `period_key` VARCHAR(10) NOT NULL,
  `status` ENUM('done', 'skipped') NOT NULL,
  `note` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_review` (`user_id`, `kind`, `period_key`),
  CONSTRAINT `fk_review_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('001_phase1_foundations.sql');
INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('002_phase2_calendar_ranges.sql');

INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('003_phase4_inbox.sql');
INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('004_habit_icons.sql');
INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('005_cancel.sql');
INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('006_review_repeat_mood.sql');

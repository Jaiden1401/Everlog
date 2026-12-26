-- 001 Phase 1 foundations (additive and non-destructive; safe on a live database)
--
--  * Soft delete (deleted_at) for everything the user can delete by hand
--  * Groundwork for future-log date ranges, goal<->month assignment,
--    goal<->habit linking and monthly-list recurrence (used in later phases)
--  * habit_versions: snapshots of a habit's previous configuration, so editing a
--    habit never rewrites what it used to be

CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `name` VARCHAR(190) NOT NULL,
  `applied_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `tasks`
  ADD COLUMN `deleted_at` DATETIME NULL DEFAULT NULL AFTER `archived_at`;

ALTER TABLE `recurrence_rules`
  ADD COLUMN `target` ENUM('daily_page', 'monthly_list') NOT NULL DEFAULT 'daily_page' AFTER `day_of_month`,
  ADD COLUMN `deleted_at` DATETIME NULL DEFAULT NULL AFTER `last_generated_date`;

ALTER TABLE `journal_entries`
  ADD COLUMN `end_date` DATE NULL DEFAULT NULL AFTER `entry_date`,
  ADD COLUMN `deleted_at` DATETIME NULL DEFAULT NULL AFTER `is_significant`;

ALTER TABLE `goals`
  ADD COLUMN `habit_id` INT UNSIGNED NULL DEFAULT NULL AFTER `parent_goal_id`,
  ADD COLUMN `progress_mode` ENUM('manual', 'habit') NOT NULL DEFAULT 'manual' AFTER `progress_pct`,
  ADD COLUMN `deleted_at` DATETIME NULL DEFAULT NULL AFTER `completed_at`,
  ADD KEY `idx_goals_habit` (`habit_id`),
  ADD CONSTRAINT `fk_goals_habit`
    FOREIGN KEY (`habit_id`) REFERENCES `habits` (`id`) ON DELETE SET NULL;

ALTER TABLE `goal_milestones`
  ADD COLUMN `deleted_at` DATETIME NULL DEFAULT NULL AFTER `completed_at`;

ALTER TABLE `habits`
  ADD COLUMN `deleted_at` DATETIME NULL DEFAULT NULL AFTER `status`;

ALTER TABLE `thoughts`
  ADD COLUMN `deleted_at` DATETIME NULL DEFAULT NULL AFTER `is_pinned`;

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

-- 006: times, repeating events, day mood, and reviews
--
--  * tasks.due_time and journal_entries.entry_time: an optional time of day.
--  * journal_entries.repeat_rule: events can repeat weekly / monthly / yearly. Only the first
--    occurrence is stored; the rest are worked out when a page is shown.
--  * entry_skips: one repeat of an event that was cancelled (the rest of the series is untouched).
--  * day_moods: one mood (1-5) and an optional line per day.
--  * review_log: which weekly / monthly reviews were done or skipped, so the prompt stays quiet.

ALTER TABLE `tasks` ADD COLUMN `due_time` TIME NULL DEFAULT NULL AFTER `due_date`;

ALTER TABLE `journal_entries`
  ADD COLUMN `entry_time` TIME NULL DEFAULT NULL AFTER `end_date`,
  ADD COLUMN `repeat_rule` ENUM('none', 'weekly', 'monthly', 'yearly') NOT NULL DEFAULT 'none' AFTER `entry_time`;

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

INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('006_review_repeat_mood.sql');

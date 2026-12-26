-- 002 Phase 2: calendar headline picks
--
-- day_headlines remembers which event you chose to show on a given day of the
-- monthly calendar when that day has several events. Date ranges for events use
-- journal_entries.end_date, which migration 001 already added.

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

INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('002_phase2_calendar_ranges.sql');

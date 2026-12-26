-- 005: cancelling tasks and events
--
-- A cancelled task or event stays in your journal, struck through, instead of being deleted.
-- Tasks: occurrences can now have the status 'cancelled' (tasks.status already allowed it).
-- Events: journal_entries.cancelled_at is set while an entry is cancelled.

ALTER TABLE `task_occurrences`
  MODIFY COLUMN `status` ENUM('open', 'completed', 'migrated', 'cancelled') NOT NULL DEFAULT 'open';

ALTER TABLE `journal_entries` ADD COLUMN `cancelled_at` DATETIME NULL DEFAULT NULL AFTER `is_significant`;

INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('005_cancel.sql');

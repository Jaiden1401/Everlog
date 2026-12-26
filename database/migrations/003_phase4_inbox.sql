-- 003 Phase 4: inbox
--
-- New thoughts land in the Inbox until you file them (turn into a task/event, or keep).
-- processed_at is NULL while a thought is waiting. Thoughts that already exist are
-- marked as processed so your Inbox starts empty.

ALTER TABLE `thoughts` ADD COLUMN `processed_at` DATETIME NULL DEFAULT NULL AFTER `is_pinned`;

UPDATE `thoughts` SET `processed_at` = `created_at` WHERE `processed_at` IS NULL;

INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('003_phase4_inbox.sql');

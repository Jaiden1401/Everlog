-- 004: habit icons and colours
--
-- icon  : an emoji (e.g. a moon) or a line-icon name starting with "bi-" (e.g. bi-moon-stars)
-- color : a hex colour such as #7da68b, used for the habit's icon and marks

ALTER TABLE `habits` ADD COLUMN `icon` VARCHAR(40) NULL DEFAULT NULL AFTER `name`;
ALTER TABLE `habits` ADD COLUMN `color` CHAR(7) NULL DEFAULT NULL AFTER `icon`;

INSERT IGNORE INTO `schema_migrations` (`name`) VALUES ('004_habit_icons.sql');

ALTER TABLE `tasks` ADD `notes` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `due_time` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `alert_mode` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `owner_edited` integer DEFAULT 0 NOT NULL;
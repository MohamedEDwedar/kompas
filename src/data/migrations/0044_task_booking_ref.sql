ALTER TABLE `tasks` ADD `booking_ref` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `mail_at` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `moved_from` text;--> statement-breakpoint
CREATE INDEX `tasks_booking_ref_idx` ON `tasks` (`sender`,`booking_ref`) WHERE booking_ref is not null;
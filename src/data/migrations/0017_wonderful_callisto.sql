CREATE TABLE `tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`mail_message_id` integer,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`sender` text NOT NULL,
	`starts_at` text,
	`ends_at` text,
	`due_at` text,
	`place` text,
	`urgency` integer DEFAULT 0 NOT NULL,
	`confidence` real NOT NULL,
	`needs_check` integer DEFAULT 0 NOT NULL,
	`change` text,
	`status` text DEFAULT 'open' NOT NULL,
	`feedback` text,
	`created_at` text NOT NULL,
	`done_at` text,
	FOREIGN KEY (`mail_message_id`) REFERENCES `mail_messages`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_mail_message_idx` ON `tasks` (`mail_message_id`);--> statement-breakpoint
CREATE INDEX `tasks_status_idx` ON `tasks` (`status`);--> statement-breakpoint
ALTER TABLE `mail_messages` ADD `triaged_at` text;--> statement-breakpoint
ALTER TABLE `mail_messages` ADD `triage_tries` integer DEFAULT 0 NOT NULL;
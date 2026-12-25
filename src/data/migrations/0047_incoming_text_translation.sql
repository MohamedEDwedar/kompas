CREATE TABLE `text_translations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`source` text NOT NULL,
	`source_lang` text,
	`lang` text NOT NULL,
	`text` text NOT NULL,
	`origin` text NOT NULL,
	`checked` text NOT NULL,
	`left_by` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `text_translations_key_idx` ON `text_translations` (`kind`,`source`,`lang`);--> statement-breakpoint
CREATE INDEX `text_translations_open_idx` ON `text_translations` (`lang`,`id`) WHERE origin = 'machine' and checked in ('flagged', 'left');--> statement-breakpoint
ALTER TABLE `transactions` ADD `text_source` text;--> statement-breakpoint
CREATE INDEX `transactions_text_source_idx` ON `transactions` (`text_source`,`booking_date`);
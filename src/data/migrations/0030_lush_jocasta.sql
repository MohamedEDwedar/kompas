CREATE TABLE `share_settlements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`share_id` text,
	`private` integer DEFAULT 0 NOT NULL,
	`from_id` text NOT NULL,
	`to_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`day` text NOT NULL,
	`transaction_id` integer,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `share_settlements_share_id_unique` ON `share_settlements` (`share_id`);--> statement-breakpoint
CREATE TABLE `share_splits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`share_id` text,
	`private` integer DEFAULT 0 NOT NULL,
	`kind` text NOT NULL,
	`attached_id` integer,
	`label` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`payer_id` text NOT NULL,
	`mode` text NOT NULL,
	`percents_json` text,
	`shares_json` text,
	`purchase_share_id` text,
	`since` text,
	`until` text,
	`cadence` text,
	`due_day` integer,
	`due_month` integer,
	`category_key` text,
	`updated_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `share_splits_share_id_unique` ON `share_splits` (`share_id`);--> statement-breakpoint
ALTER TABLE `share_members` ADD `split_income_cents` integer;
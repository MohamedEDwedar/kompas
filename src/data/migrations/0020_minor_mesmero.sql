CREATE TABLE `merchant_aliases` (
	`alias_key` text PRIMARY KEY NOT NULL,
	`merchant_key` text NOT NULL,
	`source` text NOT NULL,
	`confidence` real,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `merchant_aliases_merchant_key_idx` ON `merchant_aliases` (`merchant_key`);--> statement-breakpoint
CREATE TABLE `store_pair_decisions` (
	`a_key` text NOT NULL,
	`b_key` text NOT NULL,
	`same` integer NOT NULL,
	`source` text NOT NULL,
	`confidence` real,
	`answered` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`a_key`, `b_key`),
	CONSTRAINT "store_pair_decisions_ordered" CHECK("store_pair_decisions"."a_key" < "store_pair_decisions"."b_key")
);
--> statement-breakpoint
CREATE TABLE `store_variants` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`alias_key` text NOT NULL,
	`raw_name` text NOT NULL,
	`source` text NOT NULL,
	`first_seen` text NOT NULL,
	`last_seen` text NOT NULL,
	`seen_count` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `store_variants_key_name_source` ON `store_variants` (`alias_key`,`raw_name`,`source`);
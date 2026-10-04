CREATE TABLE `share_fields` (
	`share_id` text NOT NULL,
	`field` text NOT NULL,
	`hlc` text NOT NULL,
	PRIMARY KEY(`share_id`, `field`)
);
--> statement-breakpoint
CREATE TABLE `share_household` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`my_member_id` text NOT NULL,
	`key_gen` integer DEFAULT 1 NOT NULL,
	`carrier` text,
	`carrier_config` text,
	`created_at` text NOT NULL,
	`last_sync_at` text
);
--> statement-breakpoint
CREATE TABLE `share_inbox_seen` (
	`batch_id` text PRIMARY KEY NOT NULL,
	`applied_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `share_links` (
	`entity_type` text NOT NULL,
	`local_id` integer NOT NULL,
	`share_id` text NOT NULL,
	`deleted_hlc` text,
	PRIMARY KEY(`entity_type`, `local_id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `share_links_share_id_unique` ON `share_links` (`share_id`);--> statement-breakpoint
CREATE TABLE `share_members` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`public_key` text NOT NULL,
	`joined_at` text NOT NULL,
	`last_seen_at` text,
	`removed_at` text
);
--> statement-breakpoint
CREATE TABLE `share_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`record` text NOT NULL,
	`created_at` text NOT NULL,
	`confirmed_by` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `share_state` (
	`member_id` text PRIMARY KEY NOT NULL,
	`hlc` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `goals` ADD `share_id` text;--> statement-breakpoint
ALTER TABLE `goals` ADD `private` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `goals` ADD `updated_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `goals_share_id_unique` ON `goals` (`share_id`);--> statement-breakpoint
ALTER TABLE `purchases` ADD `origin` text DEFAULT 'own' NOT NULL;--> statement-breakpoint
ALTER TABLE `purchases` ADD `member_id` text;--> statement-breakpoint
ALTER TABLE `purchases` ADD `share_id` text;--> statement-breakpoint
ALTER TABLE `purchases` ADD `private` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchases` ADD `updated_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `purchases_share_id_unique` ON `purchases` (`share_id`);--> statement-breakpoint
ALTER TABLE `tasks` ADD `share_id` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `private` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `updated_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_share_id_unique` ON `tasks` (`share_id`);--> statement-breakpoint
ALTER TABLE `wishlist` ADD `share_id` text;--> statement-breakpoint
ALTER TABLE `wishlist` ADD `private` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `wishlist` ADD `updated_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `wishlist_share_id_unique` ON `wishlist` (`share_id`);
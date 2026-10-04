CREATE TABLE `price_quotes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`query_norm` text NOT NULL,
	`store_key` text NOT NULL,
	`source_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`size_norm` real,
	`unit` text,
	`price_cents` integer NOT NULL,
	`unit_price_cents` integer,
	`offer_json` text,
	`url` text,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `price_quotes_lookup_idx` ON `price_quotes` (`query_norm`,`store_key`,`source_id`,`fetched_at`);--> statement-breakpoint
CREATE TABLE `shopping_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`list_id` integer NOT NULL,
	`text` text NOT NULL,
	`product_id` integer,
	`qty` real DEFAULT 1 NOT NULL,
	`unit` text,
	`always` integer DEFAULT 0 NOT NULL,
	`checked` integer DEFAULT 0 NOT NULL,
	`checked_at` text,
	`origin` text NOT NULL,
	`planned_store` text,
	`planned_cents` integer,
	`planned_source` text,
	`paid_cents` integer,
	`receipt_item_id` integer,
	`sort` integer DEFAULT 0 NOT NULL,
	`share_id` text,
	`private` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`list_id`) REFERENCES `shopping_lists`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`receipt_item_id`) REFERENCES `receipt_items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_items_share_id_unique` ON `shopping_items` (`share_id`);--> statement-breakpoint
CREATE INDEX `shopping_items_list_idx` ON `shopping_items` (`list_id`);--> statement-breakpoint
CREATE INDEX `shopping_items_product_idx` ON `shopping_items` (`product_id`);--> statement-breakpoint
CREATE INDEX `shopping_items_receipt_item_idx` ON `shopping_items` (`receipt_item_id`);--> statement-breakpoint
CREATE TABLE `shopping_lists` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`rhythm` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`stores` text DEFAULT '[]' NOT NULL,
	`chosen_plan` text,
	`shopping_day` text,
	`created_at` text NOT NULL,
	`closed_at` text,
	`share_id` text,
	`private` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_lists_share_id_unique` ON `shopping_lists` (`share_id`);--> statement-breakpoint
CREATE INDEX `shopping_lists_status_ends_idx` ON `shopping_lists` (`status`,`ends_on`);--> statement-breakpoint
CREATE TABLE `shopping_word_links` (
	`word_norm` text PRIMARY KEY NOT NULL,
	`product_id` integer NOT NULL,
	`source` text NOT NULL,
	`confidence` real,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
-- Foreign keys are on only on web and in tests, so the link is also cleared by a trigger (works on the phone).
CREATE TRIGGER `shopping_items_receipt_item_gone` AFTER DELETE ON `receipt_items` BEGIN UPDATE `shopping_items` SET `receipt_item_id` = NULL WHERE `receipt_item_id` = OLD.`id`; END;

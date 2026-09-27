CREATE TABLE `product_aliases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product_id` integer NOT NULL,
	`name_norm` text NOT NULL,
	`store` text,
	`source` text NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `product_aliases_name_norm_unique` ON `product_aliases` (`name_norm`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`subcategory_id` integer NOT NULL,
	`canonical_name` text NOT NULL,
	`unit` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`subcategory_id`) REFERENCES `subcategories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_canonical_name_unique` ON `products` (`canonical_name`);--> statement-breakpoint
CREATE TABLE `subcategories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`category_id` integer NOT NULL,
	`name` text NOT NULL,
	`discretionary` integer DEFAULT 0 NOT NULL,
	`seeded` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subcategories_cat_name` ON `subcategories` (`category_id`,`name`);--> statement-breakpoint
ALTER TABLE `merchant_rules` ADD `subcategory_id` integer REFERENCES subcategories(id);--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `product_id` integer REFERENCES products(id);--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `subcategory_id` integer REFERENCES subcategories(id);--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `quantity_norm` real;--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `unit_norm` text;--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `needs_review` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `transactions` ADD `subcategory_id` integer REFERENCES subcategories(id);
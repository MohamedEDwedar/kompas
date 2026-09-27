CREATE TABLE `liability_payments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`liability_id` integer NOT NULL,
	`transaction_id` integer NOT NULL,
	`amount_cents` integer NOT NULL,
	`date` text NOT NULL,
	FOREIGN KEY (`liability_id`) REFERENCES `liabilities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `liability_payments_transaction_id_unique` ON `liability_payments` (`transaction_id`);--> statement-breakpoint
CREATE TABLE `liability_purchases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`liability_id` integer NOT NULL,
	`merchant` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`plan` text NOT NULL,
	`first_due` text,
	`instalments` integer NOT NULL,
	`remaining_cents` integer NOT NULL,
	`source` text NOT NULL,
	`transaction_id` integer,
	`category_id` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`liability_id`) REFERENCES `liabilities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);

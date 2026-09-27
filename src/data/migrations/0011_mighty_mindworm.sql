CREATE TABLE `mail_accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`provider` text NOT NULL,
	`address` text NOT NULL,
	`display` text NOT NULL,
	`status` text NOT NULL,
	`last_sync` text,
	`last_error` text,
	`secret_ref` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `mail_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mail_account_id` integer NOT NULL,
	`message_id` text NOT NULL,
	`sender` text NOT NULL,
	`subject` text NOT NULL,
	`received_at` text NOT NULL,
	`classification` text,
	`processed_at` text,
	`purchase_id` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mail_messages_acct_msg` ON `mail_messages` (`mail_account_id`,`message_id`);--> statement-breakpoint
CREATE TABLE `mail_senders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mail_account_id` integer,
	`address_pattern` text NOT NULL,
	`display_name` text NOT NULL,
	`kind_hint` text,
	`status` text NOT NULL,
	`seeded` integer DEFAULT 0 NOT NULL,
	`sample_subject` text,
	`sample_date` text,
	`message_count` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `purchase_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`purchase_id` integer NOT NULL,
	`name` text NOT NULL,
	`qty` real DEFAULT 1 NOT NULL,
	`line_total_cents` integer NOT NULL,
	`item_kind` text,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `purchases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`merchant` text NOT NULL,
	`merchant_key` text NOT NULL,
	`order_id` text,
	`purchased_at` text NOT NULL,
	`total_cents` integer NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`payment_method` text DEFAULT 'unknown' NOT NULL,
	`category_id` integer,
	`status` text NOT NULL,
	`transaction_id` integer,
	`receipt_id` integer,
	`liability_id` integer,
	`message_ref` text,
	`raw_json` text,
	`dedupe_hash` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchases_dedupe_hash_unique` ON `purchases` (`dedupe_hash`);
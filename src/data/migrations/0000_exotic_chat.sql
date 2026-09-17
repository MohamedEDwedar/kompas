CREATE TABLE `accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`provider` text NOT NULL,
	`external_id` text,
	`iban` text,
	`name` text NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`role` text DEFAULT 'current' NOT NULL,
	`in_budget` integer DEFAULT 1 NOT NULL,
	`balance_cents` integer,
	`balance_as_of` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_iban_unique` ON `accounts` (`iban`);--> statement-breakpoint
CREATE TABLE `alerts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`payload_json` text NOT NULL,
	`severity` text NOT NULL,
	`created_at` text NOT NULL,
	`scheduled_for` text,
	`notification_id` text,
	`delivered_at` text,
	`acknowledged_at` text
);
--> statement-breakpoint
CREATE INDEX `alerts_dedupe_key_idx` ON `alerts` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `alerts_scheduled_for_idx` ON `alerts` (`scheduled_for`);--> statement-breakpoint
CREATE TABLE `bank_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`provider` text NOT NULL,
	`session_id` text NOT NULL,
	`valid_until` text NOT NULL,
	`account_uids_json` text NOT NULL,
	`created_at` text NOT NULL,
	`revoked` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `budgets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`category_id` integer NOT NULL,
	`limit_cents` integer NOT NULL,
	`reference_cents` integer,
	`median_cents` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `calendar_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`month` integer NOT NULL,
	`day` integer,
	`typical_amount_cents` integer,
	`provision_id` integer,
	`kind` text NOT NULL,
	`seeded` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`provision_id`) REFERENCES `provisions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `cash_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`spent_at` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`category_id` integer NOT NULL,
	`note` text,
	`source` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`key` text NOT NULL,
	`parent_id` integer,
	`kind` text NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_key_unique` ON `categories` (`key`);--> statement-breakpoint
CREATE TABLE `commitments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`cadence` text NOT NULL,
	`due_day` integer,
	`due_month` integer,
	`category_id` integer NOT NULL,
	`merchant_rule_id` integer,
	`confirmed` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`detected_json` text,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`merchant_rule_id`) REFERENCES `merchant_rules`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `contracts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`kind` text NOT NULL,
	`provider` text NOT NULL,
	`commitment_id` integer,
	`start_date` text,
	`end_date` text,
	`notice_days` integer DEFAULT 30 NOT NULL,
	`notes` text,
	`active` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`commitment_id`) REFERENCES `commitments`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `cycles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`expected_income_cents` integer NOT NULL,
	`actual_income_cents` integer,
	`closed` integer DEFAULT 0 NOT NULL,
	`summary_json` text,
	`note` text
);
--> statement-breakpoint
CREATE TABLE `goals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`target_cents` integer NOT NULL,
	`monthly_contribution_cents` integer NOT NULL,
	`deadline` text,
	`savings_account_id` integer,
	`manual_balance_cents` integer,
	`is_buffer` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`savings_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `health_scores` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`cycle_id` integer NOT NULL,
	`savings_rate_bps` integer NOT NULL,
	`buffer_months_x100` integer NOT NULL,
	`fixed_ratio_bps` integer NOT NULL,
	`discretionary_ratio_bps` integer NOT NULL,
	`computed_at` text NOT NULL,
	FOREIGN KEY (`cycle_id`) REFERENCES `cycles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `income_sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`cadence` text NOT NULL,
	`day_of_month` integer,
	`month` integer,
	`merchant_rule_id` integer,
	`is_primary` integer DEFAULT 0 NOT NULL,
	`confirmed` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`detected_json` text,
	FOREIGN KEY (`merchant_rule_id`) REFERENCES `merchant_rules`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `item_kind_cache` (
	`name_norm` text PRIMARY KEY NOT NULL,
	`item_kind` text NOT NULL,
	`canonical_name` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `liabilities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`provider` text NOT NULL,
	`opening_balance_cents` integer NOT NULL,
	`current_balance_cents` integer NOT NULL,
	`instalment_cents` integer,
	`due_day` integer,
	`apr_bps` integer,
	`merchant_rule_id` integer,
	`active` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`merchant_rule_id`) REFERENCES `merchant_rules`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `merchant_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`merchant_key` text NOT NULL,
	`display_name` text NOT NULL,
	`category_id` integer NOT NULL,
	`confidence` real NOT NULL,
	`source` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `merchant_rules_merchant_key_unique` ON `merchant_rules` (`merchant_key`);--> statement-breakpoint
CREATE TABLE `provisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`annual_amount_cents` integer NOT NULL,
	`monthly_set_aside_cents` integer NOT NULL,
	`next_due` text,
	`category_id` integer NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `receipt_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`receipt_id` integer NOT NULL,
	`name` text NOT NULL,
	`canonical_name` text,
	`qty` real DEFAULT 1 NOT NULL,
	`unit_price_cents` integer,
	`line_total_cents` integer NOT NULL,
	`discount_cents` integer DEFAULT 0 NOT NULL,
	`item_kind` text,
	`category_id` integer,
	`kind_source` text,
	FOREIGN KEY (`receipt_id`) REFERENCES `receipts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `receipt_items_receipt_id_idx` ON `receipt_items` (`receipt_id`);--> statement-breakpoint
CREATE TABLE `receipts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`external_id` text,
	`merchant` text NOT NULL,
	`store` text,
	`purchased_at` text NOT NULL,
	`total_cents` integer NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`image_path` text,
	`raw_json` text,
	`transaction_id` integer,
	`match_confidence` real,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `receipts_source_external_id_unique` ON `receipts` (`source`,`external_id`);--> statement-breakpoint
CREATE INDEX `receipts_purchased_at_idx` ON `receipts` (`purchased_at`);--> statement-breakpoint
CREATE TABLE `reference_budgets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`household_type` text NOT NULL,
	`category_id` integer NOT NULL,
	`monthly_cents` integer NOT NULL,
	`source` text NOT NULL,
	`valid_year` integer NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sync_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job` text NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`status` text NOT NULL,
	`inserted` integer NOT NULL,
	`skipped` integer NOT NULL,
	`error` text
);
--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`booking_date` text NOT NULL,
	`value_date` text,
	`amount_cents` integer NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`counterparty_name` text,
	`counterparty_iban` text,
	`description_raw` text NOT NULL,
	`merchant_key` text NOT NULL,
	`display_name` text,
	`category_id` integer,
	`category_source` text,
	`commitment_id` integer,
	`income_source_id` integer,
	`receipt_id` integer,
	`source` text NOT NULL,
	`external_ref` text,
	`dedupe_hash` text NOT NULL,
	`needs_review` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`commitment_id`) REFERENCES `commitments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`income_source_id`) REFERENCES `income_sources`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`receipt_id`) REFERENCES `receipts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_dedupe_hash_unique` ON `transactions` (`dedupe_hash`);--> statement-breakpoint
CREATE INDEX `transactions_booking_date_idx` ON `transactions` (`booking_date`);--> statement-breakpoint
CREATE INDEX `transactions_merchant_key_idx` ON `transactions` (`merchant_key`);--> statement-breakpoint
CREATE INDEX `transactions_category_booking_date_idx` ON `transactions` (`category_id`,`booking_date`);--> statement-breakpoint
CREATE TABLE `wishlist` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`category_id` integer,
	`url` text,
	`created_at` text NOT NULL,
	`decide_after` text NOT NULL,
	`status` text NOT NULL,
	`decided_at` text,
	`transaction_id` integer,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE `receipt_sources` (
	`source_id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'not_logged_in' NOT NULL,
	`last_sync` text,
	`last_error` text,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`config_json` text,
	`updated_at` text NOT NULL
);

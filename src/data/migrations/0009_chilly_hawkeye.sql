CREATE TABLE `bank_connections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`aggregator` text DEFAULT 'enablebanking' NOT NULL,
	`aspsp_name` text NOT NULL,
	`aspsp_country` text DEFAULT 'NL' NOT NULL,
	`psu_type` text DEFAULT 'personal' NOT NULL,
	`session_id_ref` text NOT NULL,
	`valid_until` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`last_sync` text,
	`last_error` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
DROP TABLE `bank_sessions`;--> statement-breakpoint
ALTER TABLE `accounts` ADD `connection_id` integer REFERENCES bank_connections(id);
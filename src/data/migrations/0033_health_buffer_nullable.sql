PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_health_scores` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`cycle_id` integer NOT NULL,
	`savings_rate_bps` integer NOT NULL,
	`buffer_months_x100` integer,
	`fixed_ratio_bps` integer NOT NULL,
	`discretionary_ratio_bps` integer NOT NULL,
	`computed_at` text NOT NULL,
	FOREIGN KEY (`cycle_id`) REFERENCES `cycles`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
INSERT INTO `__new_health_scores`(`id`, `cycle_id`, `savings_rate_bps`, `buffer_months_x100`, `fixed_ratio_bps`, `discretionary_ratio_bps`, `computed_at`) SELECT `id`, `cycle_id`, `savings_rate_bps`, `buffer_months_x100`, `fixed_ratio_bps`, `discretionary_ratio_bps`, `computed_at` FROM `health_scores`;--> statement-breakpoint
DROP TABLE `health_scores`;--> statement-breakpoint
ALTER TABLE `__new_health_scores` RENAME TO `health_scores`;--> statement-breakpoint
PRAGMA foreign_keys=ON;

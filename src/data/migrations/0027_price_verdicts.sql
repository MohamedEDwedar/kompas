CREATE TABLE `price_verdicts` (
	`wanted_norm` text NOT NULL,
	`store` text NOT NULL,
	`title_norm` text NOT NULL,
	`unit` text NOT NULL,
	`size_norm` real NOT NULL,
	`verdict` text NOT NULL,
	`yes` real,
	`prompt_version` text NOT NULL,
	`judged_at` text NOT NULL,
	PRIMARY KEY(`wanted_norm`, `store`, `title_norm`, `unit`, `size_norm`)
);
--> statement-breakpoint
CREATE INDEX `price_verdicts_wanted_idx` ON `price_verdicts` (`wanted_norm`);--> statement-breakpoint
CREATE INDEX `price_verdicts_judged_idx` ON `price_verdicts` (`judged_at`);
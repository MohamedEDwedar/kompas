ALTER TABLE `calendar_events` ADD `show_in_provisions` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `commitments` ADD `sort_order` integer;--> statement-breakpoint
ALTER TABLE `commitments` ADD `show_in_fixed` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `commitments` ADD `provider` text;--> statement-breakpoint
ALTER TABLE `income_sources` ADD `initials` text;--> statement-breakpoint
ALTER TABLE `provisions` ADD `covered` integer DEFAULT 0 NOT NULL;
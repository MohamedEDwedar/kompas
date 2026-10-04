ALTER TABLE `income_sources` ADD `anchor_date` text;--> statement-breakpoint
ALTER TABLE `transactions` ADD `commitment_unlinked` integer DEFAULT 0 NOT NULL;
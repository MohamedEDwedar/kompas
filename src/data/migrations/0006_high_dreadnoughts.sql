CREATE UNIQUE INDEX `cycles_start_idx` ON `cycles` (`start_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `reference_budgets_idx` ON `reference_budgets` (`household_type`,`category_id`,`valid_year`);--> statement-breakpoint
CREATE INDEX `transactions_commitment_idx` ON `transactions` (`commitment_id`);
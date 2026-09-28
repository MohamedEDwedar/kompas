DROP INDEX `transactions_commitment_idx`;--> statement-breakpoint
CREATE INDEX `transactions_commitment_booking_idx` ON `transactions` (`commitment_id`,`booking_date`);--> statement-breakpoint
CREATE INDEX `transactions_needs_review_idx` ON `transactions` (`booking_date`) WHERE needs_review = 1;--> statement-breakpoint
CREATE INDEX `transactions_income_booking_idx` ON `transactions` (`income_source_id`,`booking_date`) WHERE income_source_id is not null;--> statement-breakpoint
CREATE INDEX `transactions_spend_cover_idx` ON `transactions` (`booking_date`,`category_id`,`subcategory_id`,`amount_cents`,`receipt_id`);--> statement-breakpoint
CREATE INDEX `alerts_created_at_idx` ON `alerts` (`created_at`);--> statement-breakpoint
CREATE INDEX `alerts_unread_idx` ON `alerts` (`created_at`) WHERE acknowledged_at is null;--> statement-breakpoint
CREATE INDEX `receipt_items_unclassified_idx` ON `receipt_items` (`receipt_id`) WHERE subcategory_id is null;--> statement-breakpoint
CREATE INDEX `receipts_status_idx` ON `receipts` (`status`);
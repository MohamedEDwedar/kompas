DROP INDEX `transactions_commitment_idx`;--> statement-breakpoint
CREATE INDEX `transactions_commitment_booking_idx` ON `transactions` (`commitment_id`,`booking_date`);--> statement-breakpoint
CREATE INDEX `transactions_needs_review_idx` ON `transactions` (`booking_date`) WHERE needs_review = 1;--> statement-breakpoint
CREATE INDEX `alerts_created_at_idx` ON `alerts` (`created_at`);--> statement-breakpoint
CREATE INDEX `alerts_unread_idx` ON `alerts` (`created_at`) WHERE acknowledged_at is null;--> statement-breakpoint
CREATE INDEX `receipts_status_idx` ON `receipts` (`status`);
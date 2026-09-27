CREATE INDEX `receipt_items_product_idx` ON `receipt_items` (`product_id`);--> statement-breakpoint
CREATE INDEX `transactions_account_booking_idx` ON `transactions` (`account_id`,`booking_date`);
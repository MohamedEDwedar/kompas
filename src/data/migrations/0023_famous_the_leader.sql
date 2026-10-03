CREATE INDEX `receipts_transaction_idx` ON `receipts` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `transactions_receipt_idx` ON `transactions` (`receipt_id`) WHERE receipt_id is not null;--> statement-breakpoint
CREATE INDEX `transactions_store_totals_idx` ON `transactions` (`merchant_key`,`booking_date`,`amount_cents`,`source`,`receipt_id`,`display_name`,`category_id`);
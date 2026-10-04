ALTER TABLE `commitments` ADD `type` text;--> statement-breakpoint
ALTER TABLE `commitments` ADD `start_date` text;--> statement-breakpoint
ALTER TABLE `commitments` ADD `end_date` text;--> statement-breakpoint
ALTER TABLE `commitments` ADD `notice_days` integer;--> statement-breakpoint
ALTER TABLE `commitments` ADD `notes` text;--> statement-breakpoint
ALTER TABLE `commitments` ADD `amount_unknown` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `commitments_end_date_idx` ON `commitments` (`end_date`) WHERE end_date is not null;--> statement-breakpoint
ALTER TABLE `liabilities` ADD `balance_source` text DEFAULT 'derived' NOT NULL;--> statement-breakpoint
ALTER TABLE `liability_purchases` ADD `receipt_id` integer REFERENCES receipts(id);--> statement-breakpoint
CREATE INDEX `liability_purchases_receipt_idx` ON `liability_purchases` (`receipt_id`);--> statement-breakpoint
ALTER TABLE `receipts` ADD `order_id` text;--> statement-breakpoint
ALTER TABLE `receipts` ADD `message_ref` text;--> statement-breakpoint
ALTER TABLE `receipts` ADD `refunded_at` text;--> statement-breakpoint
ALTER TABLE `receipts` ADD `payment_method` text;--> statement-breakpoint
ALTER TABLE `receipts` ADD `private` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `receipts_order_idx` ON `receipts` (`order_id`) WHERE order_id is not null;
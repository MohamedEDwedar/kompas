DROP INDEX `transactions_merchant_key_idx`;--> statement-breakpoint
ALTER TABLE `products` ADD `name_en` text;--> statement-breakpoint
ALTER TABLE `products` ADD `name_ar` text;--> statement-breakpoint
ALTER TABLE `receipts` ADD `raw_source` text;
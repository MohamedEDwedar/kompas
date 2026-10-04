ALTER TABLE `price_quotes` ADD `cached_at` text;--> statement-breakpoint
CREATE INDEX `price_quotes_cached_idx` ON `price_quotes` (`cached_at`);
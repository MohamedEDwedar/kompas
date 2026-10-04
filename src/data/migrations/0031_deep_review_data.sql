DROP INDEX `alerts_dedupe_key_idx`;--> statement-breakpoint
DELETE FROM `alerts` WHERE `id` NOT IN (SELECT min(`id`) FROM `alerts` GROUP BY `dedupe_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `alerts_dedupe_key_idx` ON `alerts` (`dedupe_key`);--> statement-breakpoint
ALTER TABLE `receipt_items` ADD `name_norm` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX `receipt_items_name_norm_idx` ON `receipt_items` (`name_norm`) WHERE name_norm <> '';--> statement-breakpoint
CREATE INDEX `llm_calls_created_at_idx` ON `llm_calls` (`created_at`);--> statement-breakpoint
CREATE INDEX `mail_messages_untriaged_idx` ON `mail_messages` (`received_at`) WHERE triaged_at is null;--> statement-breakpoint
CREATE INDEX `purchase_items_purchase_idx` ON `purchase_items` (`purchase_id`);--> statement-breakpoint
CREATE INDEX `purchases_status_purchased_idx` ON `purchases` (`status`,`purchased_at`);--> statement-breakpoint
CREATE INDEX `purchases_transaction_idx` ON `purchases` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `sync_runs_started_at_idx` ON `sync_runs` (`started_at`);
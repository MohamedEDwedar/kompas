-- Clarity C1, decision 4: an order e-mail is a normal receipt. Every own mail purchase becomes a receipt (source mail); a placeholder that
-- only waited for a debit is deleted; what pointed at a purchase points at its receipt. Dismissed purchases become delete tombstones.
CREATE TABLE `_c1_purchase_map` (`purchase_id` integer PRIMARY KEY NOT NULL, `receipt_id` integer NOT NULL);--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`) SELECT 'receipt.dismissed.' || `dedupe_hash`, 'true', datetime('now') FROM `purchases` WHERE `origin` = 'own' AND `source` = 'mail' AND `status` = 'dismissed' AND `dedupe_hash` IS NOT NULL;--> statement-breakpoint
INSERT INTO `receipts` (`source`, `external_id`, `merchant`, `purchased_at`, `total_cents`, `currency`, `raw_json`, `transaction_id`, `match_confidence`, `status`, `created_at`, `order_id`, `message_ref`, `refunded_at`, `payment_method`, `private`)
SELECT 'mail', p.`dedupe_hash`, p.`merchant`, p.`purchased_at`, p.`total_cents`, p.`currency`, p.`raw_json`,
  CASE WHEN p.`transaction_id` IS NULL THEN NULL
       WHEN t.`id` IS NULL THEN NULL
       WHEN t.`source` = 'manual' AND t.`dedupe_hash` = 'purchase:' || p.`id` AND p.`liability_id` IS NULL AND p.`status` IN ('pending', 'needs_review') THEN NULL
       ELSE t.`id` END,
  CASE WHEN p.`transaction_id` IS NOT NULL AND t.`id` IS NOT NULL AND NOT (t.`source` = 'manual' AND t.`dedupe_hash` = 'purchase:' || p.`id` AND p.`liability_id` IS NULL AND p.`status` IN ('pending', 'needs_review')) THEN 1 END,
  'confirmed', p.`created_at`, p.`order_id`, p.`message_ref`, p.`refunded_at`, p.`payment_method`, p.`private`
FROM `purchases` p LEFT JOIN `transactions` t ON t.`id` = p.`transaction_id`
WHERE p.`origin` = 'own' AND p.`source` = 'mail' AND p.`status` <> 'dismissed'
  AND NOT EXISTS (SELECT 1 FROM `receipts` r WHERE r.`source` = 'mail' AND r.`external_id` = p.`dedupe_hash`);--> statement-breakpoint
INSERT INTO `_c1_purchase_map` (`purchase_id`, `receipt_id`) SELECT p.`id`, r.`id` FROM `purchases` p JOIN `receipts` r ON r.`source` = 'mail' AND r.`external_id` = p.`dedupe_hash` WHERE p.`origin` = 'own' AND p.`source` = 'mail' AND p.`status` <> 'dismissed';--> statement-breakpoint
INSERT INTO `receipt_items` (`receipt_id`, `name`, `qty`, `line_total_cents`, `discount_cents`, `item_kind`, `name_norm`, `needs_review`)
SELECT m.`receipt_id`, i.`name`, i.`qty`, i.`line_total_cents`, 0,
  CASE WHEN i.`item_kind` IN ('staple', 'fresh', 'snack', 'drink', 'alcohol', 'ready_meal', 'household', 'personal_care', 'nonfood', 'other') THEN i.`item_kind` END, '', 0
FROM `purchase_items` i JOIN `_c1_purchase_map` m ON m.`purchase_id` = i.`purchase_id`;--> statement-breakpoint
UPDATE `transactions` SET `receipt_id` = (SELECT r.`id` FROM `receipts` r JOIN `_c1_purchase_map` m ON m.`receipt_id` = r.`id` WHERE r.`transaction_id` = `transactions`.`id` LIMIT 1) WHERE `receipt_id` IS NULL AND `id` IN (SELECT r.`transaction_id` FROM `receipts` r JOIN `_c1_purchase_map` m ON m.`receipt_id` = r.`id` WHERE r.`transaction_id` IS NOT NULL);--> statement-breakpoint
UPDATE `transactions` SET `dedupe_hash` = 'receipt:' || (SELECT m.`receipt_id` FROM `_c1_purchase_map` m WHERE 'purchase:' || m.`purchase_id` = `transactions`.`dedupe_hash`) WHERE `source` = 'manual' AND `dedupe_hash` IN (SELECT 'purchase:' || `purchase_id` FROM `_c1_purchase_map`) AND `id` IN (SELECT `transaction_id` FROM `receipts` WHERE `transaction_id` IS NOT NULL);--> statement-breakpoint
UPDATE `liability_purchases` SET `receipt_id` = (SELECT m.`receipt_id` FROM `_c1_purchase_map` m JOIN `purchases` p ON p.`id` = m.`purchase_id` WHERE p.`liability_id` = `liability_purchases`.`liability_id` AND p.`transaction_id` = `liability_purchases`.`transaction_id` LIMIT 1) WHERE `source` = 'mail' AND `transaction_id` IS NOT NULL;--> statement-breakpoint
UPDATE `liability_purchases` SET `receipt_id` = (SELECT m.`receipt_id` FROM `_c1_purchase_map` m JOIN `purchases` p ON p.`id` = m.`purchase_id` WHERE p.`liability_id` = `liability_purchases`.`liability_id` AND p.`merchant` = `liability_purchases`.`merchant` AND p.`total_cents` = `liability_purchases`.`amount_cents` LIMIT 1) WHERE `source` = 'mail' AND `receipt_id` IS NULL;--> statement-breakpoint
UPDATE `wishlist` SET `transaction_id` = NULL WHERE `transaction_id` IN (SELECT `id` FROM `transactions` WHERE `source` = 'manual' AND `dedupe_hash` LIKE 'purchase:%' AND `id` NOT IN (SELECT `transaction_id` FROM `receipts` WHERE `transaction_id` IS NOT NULL));--> statement-breakpoint
UPDATE `liability_purchases` SET `transaction_id` = NULL WHERE `transaction_id` IN (SELECT `id` FROM `transactions` WHERE `source` = 'manual' AND `dedupe_hash` LIKE 'purchase:%' AND `id` NOT IN (SELECT `transaction_id` FROM `receipts` WHERE `transaction_id` IS NOT NULL));--> statement-breakpoint
UPDATE `purchases` SET `transaction_id` = NULL WHERE `transaction_id` IN (SELECT `id` FROM `transactions` WHERE `source` = 'manual' AND `dedupe_hash` LIKE 'purchase:%' AND `id` NOT IN (SELECT `transaction_id` FROM `receipts` WHERE `transaction_id` IS NOT NULL));--> statement-breakpoint
DELETE FROM `transactions` WHERE `source` = 'manual' AND `dedupe_hash` LIKE 'purchase:%' AND `id` NOT IN (SELECT `transaction_id` FROM `receipts` WHERE `transaction_id` IS NOT NULL);--> statement-breakpoint
UPDATE `mail_messages` SET `purchase_id` = NULL WHERE `purchase_id` IN (SELECT `id` FROM `purchases` WHERE `origin` = 'own' AND `source` = 'mail' AND `status` = 'dismissed');--> statement-breakpoint
UPDATE `mail_messages` SET `purchase_id` = (SELECT `receipt_id` FROM `_c1_purchase_map` WHERE `purchase_id` = `mail_messages`.`purchase_id`) WHERE `purchase_id` IN (SELECT `purchase_id` FROM `_c1_purchase_map`);--> statement-breakpoint
INSERT OR IGNORE INTO `purchases` (`source`, `merchant`, `merchant_key`, `purchased_at`, `total_cents`, `category_id`, `status`, `transaction_id`, `dedupe_hash`, `created_at`)
SELECT 'manual', p.`merchant`, p.`merchant_key`, t.`booking_date`, -t.`amount_cents`, t.`category_id`, 'matched', t.`id`, 'split-tx:' || t.`id`, datetime('now')
FROM `purchases` p JOIN `share_splits` s ON s.`kind` = 'purchase' AND s.`attached_id` = p.`id` JOIN `_c1_purchase_map` m ON m.`purchase_id` = p.`id` JOIN `receipts` r ON r.`id` = m.`receipt_id` JOIN `transactions` t ON t.`id` = r.`transaction_id`
WHERE t.`amount_cents` < 0 AND t.`source` <> 'manual' GROUP BY t.`id`;--> statement-breakpoint
UPDATE `share_splits` SET `attached_id` = (SELECT a.`id` FROM `purchases` a WHERE a.`dedupe_hash` = 'split-tx:' || (SELECT r.`transaction_id` FROM `receipts` r JOIN `_c1_purchase_map` m ON m.`receipt_id` = r.`id` WHERE m.`purchase_id` = `share_splits`.`attached_id`)) WHERE `kind` = 'purchase' AND `attached_id` IN (SELECT `purchase_id` FROM `_c1_purchase_map`);--> statement-breakpoint
UPDATE `share_links` SET `entity_type` = 'receipt', `local_id` = (SELECT `receipt_id` FROM `_c1_purchase_map` WHERE `purchase_id` = `share_links`.`local_id`) WHERE `entity_type` = 'purchase' AND `local_id` IN (SELECT `purchase_id` FROM `_c1_purchase_map`);--> statement-breakpoint
DELETE FROM `purchase_items` WHERE `purchase_id` IN (SELECT `id` FROM `purchases` WHERE `origin` = 'own' AND `source` = 'mail');--> statement-breakpoint
DELETE FROM `purchases` WHERE `origin` = 'own' AND `source` = 'mail';--> statement-breakpoint
UPDATE `alerts` SET `acknowledged_at` = datetime('now') WHERE `acknowledged_at` IS NULL AND `kind` IN ('payment_method_question', 'purchase_pending_stale', 'refund_match_question');--> statement-breakpoint
DELETE FROM `settings` WHERE `key` LIKE 'orderMatch.answer.%';--> statement-breakpoint
DROP TABLE `_c1_purchase_map`;

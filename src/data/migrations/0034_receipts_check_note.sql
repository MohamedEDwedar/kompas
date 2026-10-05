DROP INDEX `receipts_status_idx`;--> statement-breakpoint
ALTER TABLE `receipts` ADD `check_note` text;--> statement-breakpoint
-- Auto-record: a needs_review receipt keeps what is known of its last check as a quiet note (a sum off by more than 5 cents, or no lines).
UPDATE `receipts` SET `check_note` = CASE
  WHEN NOT EXISTS (SELECT 1 FROM `receipt_items` i WHERE i.`receipt_id` = `receipts`.`id`) THEN json_object('reason', 'no_items', 'diffCents', abs(`total_cents`))
  WHEN abs((SELECT sum(i.`line_total_cents`) FROM `receipt_items` i WHERE i.`receipt_id` = `receipts`.`id`) - `total_cents`) > 5 THEN json_object('reason', 'sum_mismatch', 'diffCents', abs((SELECT sum(i.`line_total_cents`) FROM `receipt_items` i WHERE i.`receipt_id` = `receipts`.`id`) - `total_cents`))
  END WHERE `status` = 'needs_review';--> statement-breakpoint
UPDATE `receipts` SET `status` = 'confirmed' WHERE `status` IN ('parsed', 'needs_review');--> statement-breakpoint
DELETE FROM `alerts` WHERE `kind` = 'receipt_needs_review' AND `acknowledged_at` IS NULL;

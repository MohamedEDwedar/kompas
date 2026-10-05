-- Clarity C1, decision 7: Outstanding is derived. A liability that was waiting for its balance is unknown; one with no purchase, or whose stored balance is not what its purchases and payments make, was typed by the owner.
UPDATE `liabilities` SET `balance_source` = 'unknown' WHERE `id` IN (SELECT CAST(substr(`key`, 11, instr(substr(`key`, 11), '.') - 1) AS integer) FROM `settings` WHERE `key` LIKE 'liability.%.needsBalance' AND `value` = '1');--> statement-breakpoint
UPDATE `liabilities` SET `balance_source` = 'owner' WHERE `balance_source` = 'derived' AND NOT EXISTS (SELECT 1 FROM `liability_purchases` lp WHERE lp.`liability_id` = `liabilities`.`id`);--> statement-breakpoint
UPDATE `liabilities` SET `balance_source` = 'owner' WHERE `balance_source` = 'derived' AND `current_balance_cents` <> max(0, `opening_balance_cents` - COALESCE((SELECT sum(p.`amount_cents`) FROM `liability_payments` p WHERE p.`liability_id` = `liabilities`.`id`), 0));--> statement-breakpoint
DELETE FROM `settings` WHERE `key` LIKE 'liability.%.needsBalance';--> statement-breakpoint
UPDATE `alerts` SET `acknowledged_at` = datetime('now') WHERE `kind` = 'liability_needs_balance' AND `acknowledged_at` IS NULL;

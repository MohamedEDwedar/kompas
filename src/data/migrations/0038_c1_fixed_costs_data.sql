-- Clarity C1, decision 6: contracts merge into fixed costs. Each active contract's facts move onto a fixed cost; the contracts table is dropped by 0040.
CREATE TABLE `_c1_contract_map` (`contract_id` integer PRIMARY KEY NOT NULL, `commitment_id` integer NOT NULL);--> statement-breakpoint
INSERT INTO `_c1_contract_map` (`contract_id`, `commitment_id`) SELECT min(c.`id`), c.`commitment_id` FROM `contracts` c JOIN `commitments` m ON m.`id` = c.`commitment_id` WHERE c.`active` = 1 GROUP BY c.`commitment_id`;--> statement-breakpoint
CREATE TABLE `_c1_debit` AS SELECT c.`id` AS `contract_id`, (SELECT t.`id` FROM `transactions` t WHERE t.`amount_cents` < 0 AND (lower(t.`display_name`) = lower(c.`provider`) OR t.`merchant_key` = 'name:' || upper(c.`provider`)) ORDER BY t.`booking_date` DESC, t.`id` DESC LIMIT 1) AS `tx_id` FROM `contracts` c WHERE c.`active` = 1;--> statement-breakpoint
INSERT INTO `commitments` (`label`, `amount_cents`, `cadence`, `due_day`, `category_id`, `confirmed`, `active`, `detected_json`, `provider`, `type`, `start_date`, `end_date`, `notice_days`, `notes`, `amount_unknown`)
SELECT c.`label`, COALESCE(-t.`amount_cents`, 0), 'monthly', CASE WHEN t.`id` IS NULL THEN NULL ELSE CAST(substr(t.`booking_date`, 9, 2) AS integer) END,
  COALESCE(t.`category_id`,
    (SELECT `id` FROM `categories` WHERE `key` = CASE c.`kind` WHEN 'energie' THEN 'energie' WHEN 'zorg' THEN 'zorgverzekering' WHEN 'telefoon' THEN 'telefoon' WHEN 'internet' THEN 'abonnementen' WHEN 'verzekering' THEN 'verzekeringen' ELSE 'overig' END),
    (SELECT `id` FROM `categories` WHERE `key` = 'overig'), (SELECT min(`id`) FROM `categories`)),
  1, 1, json_object('manual', json('true'), 'fromContract', c.`id`), c.`provider`,
  CASE c.`kind` WHEN 'energie' THEN 'energy' WHEN 'zorg' THEN 'health_insurance' WHEN 'telefoon' THEN 'phone' WHEN 'internet' THEN 'internet' WHEN 'verzekering' THEN 'insurance' ELSE 'other' END,
  c.`start_date`, c.`end_date`, c.`notice_days`, c.`notes`, CASE WHEN t.`id` IS NULL THEN 1 ELSE 0 END
FROM `contracts` c LEFT JOIN `_c1_debit` d ON d.`contract_id` = c.`id` LEFT JOIN `transactions` t ON t.`id` = d.`tx_id`
WHERE c.`active` = 1 AND c.`id` NOT IN (SELECT `contract_id` FROM `_c1_contract_map`);--> statement-breakpoint
INSERT INTO `_c1_contract_map` (`contract_id`, `commitment_id`) SELECT json_extract(`detected_json`, '$.fromContract'), `id` FROM `commitments` WHERE json_valid(`detected_json`) AND json_extract(`detected_json`, '$.fromContract') IS NOT NULL;--> statement-breakpoint
UPDATE `commitments` SET `detected_json` = json_object('manual', json('true')) WHERE json_valid(`detected_json`) AND json_extract(`detected_json`, '$.fromContract') IS NOT NULL;--> statement-breakpoint
UPDATE `commitments` SET
  `type` = (SELECT CASE c.`kind` WHEN 'energie' THEN 'energy' WHEN 'zorg' THEN 'health_insurance' WHEN 'telefoon' THEN 'phone' WHEN 'internet' THEN 'internet' WHEN 'verzekering' THEN 'insurance' ELSE 'other' END FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`),
  `provider` = COALESCE(NULLIF(`provider`, ''), (SELECT c.`provider` FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`)),
  `start_date` = (SELECT c.`start_date` FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`),
  `end_date` = (SELECT c.`end_date` FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`),
  `notice_days` = (SELECT c.`notice_days` FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`),
  `notes` = (SELECT c.`notes` FROM `contracts` c JOIN `_c1_contract_map` m ON m.`contract_id` = c.`id` WHERE m.`commitment_id` = `commitments`.`id`)
WHERE `id` IN (SELECT `commitment_id` FROM `_c1_contract_map`);--> statement-breakpoint
UPDATE `alerts` SET
  `payload_json` = json_set(`payload_json`, '$.route', '/plan/fixed/' || (SELECT `commitment_id` FROM `_c1_contract_map` WHERE `contract_id` = CAST(substr(`dedupe_key`, 19, instr(substr(`dedupe_key`, 19), ':') - 1) AS integer))),
  `dedupe_key` = 'contract_expiring:' || (SELECT `commitment_id` FROM `_c1_contract_map` WHERE `contract_id` = CAST(substr(`dedupe_key`, 19, instr(substr(`dedupe_key`, 19), ':') - 1) AS integer)) || substr(substr(`dedupe_key`, 19), instr(substr(`dedupe_key`, 19), ':'))
WHERE `kind` = 'contract_expiring' AND `dedupe_key` LIKE 'contract_expiring:%:%' AND EXISTS (SELECT 1 FROM `_c1_contract_map` WHERE `contract_id` = CAST(substr(`dedupe_key`, 19, instr(substr(`dedupe_key`, 19), ':') - 1) AS integer));--> statement-breakpoint
DELETE FROM `settings` WHERE `key` LIKE 'contracts.notContract.%';--> statement-breakpoint
DROP TABLE `_c1_debit`;--> statement-breakpoint
DROP TABLE `_c1_contract_map`;

ALTER TABLE `commitments` ADD `reserve_cents` integer;--> statement-breakpoint
ALTER TABLE `commitments` ADD `reserve_since` text;--> statement-breakpoint
-- The quarterly and yearly costs already there are set aside from today on: until a whole interval has passed, the bill's own period also takes what was not (engine/budget.ts).
-- The converted provisions below get no day: they were set aside before. A cost another member shares has no row here, so its day is a setting.
UPDATE `commitments` SET `reserve_since` = date('now', 'localtime') WHERE `cadence` <> 'monthly';--> statement-breakpoint
INSERT OR REPLACE INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'reserve.since', '"' || date('now', 'localtime') || '"', datetime('now') WHERE EXISTS (SELECT 1 FROM `share_splits` WHERE `kind` = 'commitment');--> statement-breakpoint
-- Clarity C6: provisions become yearly fixed costs with a reserve (income ones a yearly income), and the seeded yearly calendar costs go. Provisions stay in the table, inactive.
-- A quarterly or yearly cost without a month fell due in no period: it takes the month of its last payment, or the one next to it when that payment slipped over the month's end (its day 23 days or more away).
-- With 8 to 22 days between them the day (a median) and the payment are not of one bill: no month, until the owner picks one. It sets its third or twelfth aside all the same.
UPDATE `commitments` SET `due_month` = (CAST(substr(`last_seen`, 6, 2) AS integer) - 1 + CASE
  WHEN `due_day` - CAST(substr(`last_seen`, 9, 2) AS integer) > 15 THEN 11
  WHEN CAST(substr(`last_seen`, 9, 2) AS integer) - `due_day` > 15 THEN 1 ELSE 0 END) % 12 + 1
WHERE `cadence` IN ('quarterly', 'yearly') AND `due_month` IS NULL AND `last_seen` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*' AND CAST(substr(`last_seen`, 6, 2) AS integer) BETWEEN 1 AND 12
  AND (`due_day` IS NULL OR abs(`due_day` - CAST(substr(`last_seen`, 9, 2) AS integer)) NOT BETWEEN 8 AND 22);--> statement-breakpoint
-- A yearly cost of the detector had the month of its last booking, also of one that slipped over the month's end (the 1st, booked on 31 January): it moves to the month it is due in, by the same rule.
CREATE TABLE `_c6_moved` (`id` integer PRIMARY KEY NOT NULL);--> statement-breakpoint
INSERT INTO `_c6_moved` (`id`) SELECT `id` FROM `commitments`
WHERE `cadence` = 'yearly' AND `last_seen` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*' AND `due_month` = CAST(substr(`last_seen`, 6, 2) AS integer)
  AND abs(`due_day` - CAST(substr(`last_seen`, 9, 2) AS integer)) > 22
  AND CASE WHEN json_valid(`detected_json`) THEN json_type(`detected_json`, '$.dates') = 'array' AND coalesce(json_extract(`detected_json`, '$.edited'), 0) = 0 ELSE 0 END;--> statement-breakpoint
UPDATE `commitments` SET `due_month` = (`due_month` - 1 + CASE WHEN `due_day` > CAST(substr(`last_seen`, 9, 2) AS integer) THEN 11 ELSE 1 END) % 12 + 1 WHERE `id` IN (SELECT `id` FROM `_c6_moved`);--> statement-breakpoint
-- What was said about its old month is out of date: an open "did not come through. Cancelled?" (Yes would end a living bill) and the reminders still to come.
UPDATE `alerts` SET `acknowledged_at` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE `acknowledged_at` IS NULL AND EXISTS (SELECT 1 FROM `_c6_moved` m WHERE `alerts`.`dedupe_key` GLOB 'commitment_missing:' || m.`id` || ':*');--> statement-breakpoint
DELETE FROM `alerts` WHERE `acknowledged_at` IS NULL AND `scheduled_for` >= strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')
  AND EXISTS (SELECT 1 FROM `_c6_moved` m WHERE `alerts`.`dedupe_key` GLOB 'commitment_due:' || m.`id` || ':*');--> statement-breakpoint
DROP TABLE `_c6_moved`;--> statement-breakpoint
-- The amounts of the coming mornings were worked out by the old rules; the first sync writes them again.
DELETE FROM `alerts` WHERE `kind` = 'daily_allowance' AND `acknowledged_at` IS NULL AND `scheduled_for` >= strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime');--> statement-breakpoint
CREATE TABLE `_c6_seed` (`label` text PRIMARY KEY NOT NULL, `key` text NOT NULL, `category_key` text NOT NULL);--> statement-breakpoint
INSERT INTO `_c6_seed` (`label`, `key`, `category_key`) VALUES
  ('Eigen risico', 'calendar:eigen-risico', 'gezondheid'),
  ('Gemeentelijke belastingen', 'calendar:gemeentelijke-belastingen', 'belastingen'),
  ('Waterschapsbelasting', 'calendar:waterschapsbelasting', 'belastingen'),
  ('APK & onderhoud', 'calendar:apk-onderhoud', 'vervoer'),
  ('Vakantie', 'calendar:vakantie', 'vakantie'),
  ('Sinterklaas & kerst', 'calendar:sinterklaas-kerst', 'cadeaus');--> statement-breakpoint
CREATE TABLE `_c6_map` (`provision_id` integer PRIMARY KEY NOT NULL, `income` integer NOT NULL, `label` text NOT NULL, `due_day` integer, `due_month` integer, `seed_key` text, `commitment_id` integer);--> statement-breakpoint
-- A date that is not a date gives no day and no month, as a provision without one.
INSERT INTO `_c6_map` (`provision_id`, `income`, `label`, `due_day`, `due_month`, `seed_key`)
SELECT p.`id`, p.`kind` = 'inkomen', lower(p.`label`), CASE WHEN d.`id` IS NOT NULL THEN CAST(substr(p.`next_due`, 9, 2) AS integer) END, CASE WHEN d.`id` IS NOT NULL THEN CAST(substr(p.`next_due`, 6, 2) AS integer) END,
  (SELECT min(s.`key`) FROM `calendar_events` e JOIN `_c6_seed` s ON s.`label` = e.`label` WHERE e.`provision_id` = p.`id` AND e.`seeded` = 1)
FROM `provisions` p LEFT JOIN `provisions` d ON d.`id` = p.`id` AND d.`next_due` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'
  AND CAST(substr(d.`next_due`, 6, 2) AS integer) BETWEEN 1 AND 12 AND CAST(substr(d.`next_due`, 9, 2) AS integer) BETWEEN 1 AND 31
WHERE p.`active` = 1;--> statement-breakpoint
-- An income provision was never money to set aside. Its sheet could not store the real month, so it gets none and counts in no period until the owner picks one. One with the name of a yearly income already known is only switched off.
INSERT INTO `income_sources` (`label`, `amount_cents`, `cadence`, `day_of_month`, `month`, `is_primary`, `confirmed`, `active`, `detected_json`)
SELECT p.`label`, p.`annual_amount_cents`, 'yearly', NULL, NULL, 0, 1, 1, '{"manual":true}'
FROM `_c6_map` m JOIN `provisions` p ON p.`id` = m.`provision_id`
WHERE m.`income` = 1 AND NOT EXISTS (SELECT 1 FROM `income_sources` i WHERE i.`active` = 1 AND i.`cadence` = 'yearly' AND lower(i.`label`) = m.`label` AND trim(m.`label`) <> '')
ORDER BY p.`id`;--> statement-breakpoint
-- The first provision named like a quarterly or yearly cost that sets money aside is that cost. One that sets nothing aside (no amount known, contract ended or not started) does not take its place.
UPDATE `_c6_map` SET `commitment_id` = (
  SELECT min(c.`id`) FROM `commitments` c
  WHERE c.`active` = 1 AND c.`confirmed` = 1 AND c.`cadence` <> 'monthly' AND c.`amount_cents` > 0 AND (c.`start_date` IS NULL OR c.`start_date` <= date('now')) AND (c.`end_date` IS NULL OR c.`end_date` >= date('now')) AND lower(c.`label`) = `_c6_map`.`label`)
WHERE `income` = 0 AND trim(`label`) <> '' AND NOT EXISTS (SELECT 1 FROM `_c6_map` o WHERE o.`income` = 0 AND o.`label` = `_c6_map`.`label` AND o.`provision_id` < `_c6_map`.`provision_id`);--> statement-breakpoint
-- A yearly cost still without a month takes that of the provision it replaces, and its day when it has none.
UPDATE `commitments` SET `due_day` = coalesce(`due_day`, (SELECT m.`due_day` FROM `_c6_map` m WHERE m.`commitment_id` = `commitments`.`id`)), `due_month` = (SELECT m.`due_month` FROM `_c6_map` m WHERE m.`commitment_id` = `commitments`.`id`)
WHERE `cadence` = 'yearly' AND `due_month` IS NULL AND `id` IN (SELECT `commitment_id` FROM `_c6_map` WHERE `due_month` IS NOT NULL);--> statement-breakpoint
-- The rest become a yearly cost each. A set-aside other than a twelfth stays as the owner's own reserve, 0 too.
INSERT INTO `commitments` (`label`, `amount_cents`, `cadence`, `due_day`, `due_month`, `category_id`, `confirmed`, `active`, `detected_json`, `merchant_key`, `show_in_fixed`, `reserve_cents`)
SELECT p.`label`, p.`annual_amount_cents`, 'yearly', m.`due_day`, m.`due_month`,
  coalesce((SELECT c.`id` FROM `categories` c WHERE c.`id` = p.`category_id` AND c.`key` NOT IN ('sparen', 'overig')), (SELECT c.`id` FROM `categories` c JOIN `_c6_seed` s ON s.`category_key` = c.`key` WHERE s.`key` = m.`seed_key`), (SELECT c.`id` FROM `categories` c WHERE c.`key` = 'overig'), p.`category_id`),
  1, 1, '{"fromProvision":' || p.`id` || '}',
  CASE WHEN m.`seed_key` IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `_c6_map` o WHERE o.`income` = 0 AND o.`seed_key` = m.`seed_key` AND o.`provision_id` < m.`provision_id`) THEN m.`seed_key` ELSE 'provision:' || p.`id` END,
  1, CASE WHEN p.`monthly_set_aside_cents` = CAST(round(p.`annual_amount_cents` / 12.0) AS integer) THEN NULL ELSE p.`monthly_set_aside_cents` END
FROM `_c6_map` m JOIN `provisions` p ON p.`id` = m.`provision_id` WHERE m.`income` = 0 AND m.`commitment_id` IS NULL ORDER BY p.`id`;--> statement-breakpoint
UPDATE `_c6_map` SET `commitment_id` = (SELECT c.`id` FROM `commitments` c WHERE c.`detected_json` = '{"fromProvision":' || `_c6_map`.`provision_id` || '}') WHERE `income` = 0 AND `commitment_id` IS NULL;--> statement-breakpoint
UPDATE `commitments` SET `detected_json` = '{"origin":"provision"}' WHERE `id` IN (SELECT `commitment_id` FROM `_c6_map`) AND `detected_json` LIKE '{"fromProvision":%';--> statement-breakpoint
-- A seeded cost that lives on under another name, or that the owner made an income, is remembered as deleted: seeding does not make it again.
INSERT OR IGNORE INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'recurring.dismissed.commitment:' || s.`key`, 'true', datetime('now') FROM `_c6_seed` s
WHERE EXISTS (SELECT 1 FROM `calendar_events` e JOIN `provisions` p ON p.`id` = e.`provision_id` WHERE e.`label` = s.`label` AND e.`seeded` = 1) AND NOT EXISTS (SELECT 1 FROM `commitments` c WHERE c.`merchant_key` = s.`key`);--> statement-breakpoint
-- The "in 30 days" alert of an event names the fixed cost now, so it is not raised a second time.
UPDATE OR IGNORE `alerts` SET `dedupe_key` = 'calendar_upcoming:c' || (SELECT m.`commitment_id` FROM `calendar_events` e JOIN `_c6_map` m ON m.`provision_id` = e.`provision_id` WHERE e.`id` = CAST(substr(`alerts`.`dedupe_key`, 19) AS integer)) || substr(`dedupe_key`, -11)
WHERE `kind` = 'calendar_upcoming' AND `dedupe_key` GLOB 'calendar_upcoming:[0-9]*:[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  AND EXISTS (SELECT 1 FROM `calendar_events` e JOIN `_c6_map` m ON m.`provision_id` = e.`provision_id` WHERE m.`commitment_id` IS NOT NULL AND e.`id` = CAST(substr(`alerts`.`dedupe_key`, 19) AS integer));--> statement-breakpoint
UPDATE `provisions` SET `active` = 0 WHERE `active` = 1;--> statement-breakpoint
DELETE FROM `calendar_events` WHERE `kind` = 'cost' AND `seeded` = 1;--> statement-breakpoint
DROP TABLE `_c6_map`;--> statement-breakpoint
DROP TABLE `_c6_seed`;

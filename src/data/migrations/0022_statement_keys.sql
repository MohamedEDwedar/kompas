-- Statement import revisit (Oct 2026). The old hashes are replaced by the statement keys on the next import
-- (rekeyLegacyRows, src/data/repos/import.ts: the keys need the card-line reader). Here: rows the old card-line reader
-- named after the whole line ("BEA GOOGLE PAY LIDL VEGHEL NR 30.05.26 …"), and rows
-- keyed by a collecting payment service's IBAN (Adyen, "… via Tikkie"), open again for the normaliser and the
-- classifier: the next import finishes them (listUnfinished). Rows the owner filed, or that a fixed cost, an income,
-- a receipt or a purchase holds, keep their key.
UPDATE transactions SET merchant_key = '', category_id = NULL, subcategory_id = NULL, category_source = NULL, prompt_version = NULL, needs_review = 0
WHERE source = 'camt' AND commitment_id IS NULL AND income_source_id IS NULL AND receipt_id IS NULL
  AND (category_source IS NULL OR category_source IN ('rule', 'llm'))
  AND id NOT IN (SELECT transaction_id FROM purchases WHERE transaction_id IS NOT NULL)
  AND (merchant_key LIKE 'name:BEA %' OR merchant_key LIKE 'name:ECOM %' OR merchant_key LIKE 'name:GEA %'
    OR (merchant_key LIKE 'iban:%' AND (counterparty_name LIKE '% via %' OR substr(counterparty_iban, 5, 4) = 'ADYB')));
--> statement-breakpoint
DELETE FROM merchant_rules WHERE source <> 'manual' AND (merchant_key LIKE 'name:BEA %' OR merchant_key LIKE 'name:ECOM %' OR merchant_key LIKE 'name:GEA %');
--> statement-breakpoint
DELETE FROM store_variants WHERE alias_key LIKE 'name:BEA %' OR alias_key LIKE 'name:ECOM %' OR alias_key LIKE 'name:GEA %';

import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { resolveStore } from '@/data/repos/stores';
import { isIntermediary, merchantSimilarity } from '@/integrations/mail/match';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { addDays, daysBetween } from '@/lib/dateMath';

// The money can come some days before the mail says that it was paid, and long after one that says "on its way".
const BEFORE_DAYS = 14, AFTER_DAYS = 45;

/**
 * T12b-a: the money of a refund is filed as what was bought, not under Refund, so that a category and its budget say what was really spent. Only when a mail tied the refund to an
 * order (its alert carries receipt, amount and day) and that order has its debit, filed under a variable category: a fixed one would take it out of Left to spend. The credit is the
 * nearest to the mail of exactly that amount, by the shop or through a payment service, not before the debit, and not one that the owner filed, nor of a payer that the owner files
 * under Refund (M-5). An order that nobody has sorted yet takes its refund along once it is sorted (M-4). Returns how many it filed. What
 * went out and what is kept do not change; a period that has closed keeps the figures it stored.
 */
export async function fileRefunds(db: Db): Promise<number> {
  const credits = await db.all<{ id: number; day: string; cents: number; key: string; name: string | null; shown: string | null; description: string }>(sql`
    select t.id as id, t.booking_date as day, t.amount_cents as cents, t.merchant_key as key, t.counterparty_name as name, t.display_name as shown, t.description_raw as description
    from transactions t join categories k on k.id = t.category_id
    where k.key = ${CATEGORY_KEY.refund} and t.amount_cents > 0 and t.category_source is not 'manual' and t.income_source_id is null and t.commitment_id is null
      and not exists (select 1 from merchant_rules m where m.merchant_key = t.merchant_key and m.source = 'manual' and m.category_id = t.category_id)`);
  if (!credits.length) return 0;
  const refunds = (await db.all<{ mark: string; shop: string; key: string; day: string; categoryId: number; subcategoryId: number | null }>(sql`
    select a.dedupe_key as mark, r.merchant as shop, d.merchant_key as key, d.booking_date as day, d.category_id as categoryId, d.subcategory_id as subcategoryId
    from alerts a join receipts r on r.id = cast(substr(a.dedupe_key, ${'refund_received:'.length + 1}) as integer)
      join transactions d on d.id = r.transaction_id join categories k on k.id = d.category_id
    where a.dedupe_key >= 'refund_received:' and a.dedupe_key < 'refund_received;' and d.amount_cents < 0 and d.category_source is not null and k.kind = 'variable'`))
    .map((r) => { const [, , cents, mailed] = r.mark.split(':'); return { ...r, cents: Number(cents), mailed }; });
  const store = new Map<string, string>();
  const storeOf = async (key: string) => { if (!store.has(key)) store.set(key, await resolveStore(db, key)); return store.get(key)!; };
  const pairs = [];
  for (const r of refunds) {
    for (const c of credits) {
      if (c.cents !== r.cents || c.day < r.day || c.day < addDays(r.mailed, -BEFORE_DAYS) || c.day > addDays(r.mailed, AFTER_DAYS)) continue;
      const sameShop = merchantSimilarity(r.shop, [c.name, c.shown]) > 0 || isIntermediary(c.name ?? c.shown ?? '', c.description) || (await storeOf(c.key)) === (await storeOf(r.key));
      if (sameShop) pairs.push({ r, c, away: Math.abs(daysBetween(r.mailed, c.day)) });
    }
  }
  const used = new Set<unknown>();
  let filed = 0;
  for (const { r, c } of pairs.sort((a, b) => a.away - b.away || a.c.id - b.c.id)) {
    if (used.has(r) || used.has(c)) continue;
    used.add(r).add(c);
    await db.run(sql`update transactions set category_id = ${r.categoryId}, subcategory_id = ${r.subcategoryId}, category_source = 'rule', prompt_version = null where id = ${c.id}`);
    filed++;
  }
  return filed;
}

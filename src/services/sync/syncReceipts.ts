import type { Db } from '@/data/db';
import { insertReceipt, lineslessReceiptId, receiptExists, replaceReceiptItems, type NewReceipt } from '@/data/repos/receipts';
import { getSourceRow, upsertSourceRow } from '@/data/repos/receiptSources';
import { receiptSources } from '@/integrations/receipts/registry';
import { NotLoggedIn, SourceUnavailable, type ReceiptSource } from '@/integrations/receipts/source';
import { classifyPending } from '@/integrations/receipts/classify';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';
import { translateProducts } from '@/integrations/receipts/productNames';
import { linesMatchTotal } from '@/integrations/receipts/sanity';
import { log } from '@/lib/log';
import { rematchReceipts } from './steps/rematchReceipts';

// Phase 7 (phone spec §7 step 3, §9, §16.6): every logged-in store source, at most every 6 h (a pull-to-refresh
// forces it). New receipts land like scanned ones — items, then kinds and the bank match — and never change spend
// (§9.5). A failure is counted per source; three in a row (or a refused login) put one alert in the inbox via
// the receipt_source_failing rule. One source failing never stops the others, and this never throws.
const SIX_H = 6 * 3600_000;
const OVERLAP_MS = 3 * 86_400_000; // receipts post late; the dedupe absorbs the overlap
const FIRST_MS = 90 * 86_400_000;

export type SyncReceiptsResult = Record<string, { inserted: number; skipped: number; error?: string }>;

export async function syncOneSource(db: Db, src: ReceiptSource, since: Date): Promise<{ inserted: number; skipped: number }> {
  let inserted = 0, skipped = 0;
  const source = src.id as NewReceipt['source'];
  for (const s of await src.listReceipts(since)) {
    // A receipt stored without its lines (the app died in between) is incomplete, not known: its lines are read again.
    const incomplete = await lineslessReceiptId(db, source, s.externalId);
    if (incomplete == null && (await receiptExists(db, source, s.externalId))) { skipped++; continue; }
    const r = await src.getReceipt(s.externalId);
    // Shops repair: lines far from the total were misread; the receipt is kept, for review (never log raw_source).
    const adds = linesMatchTotal(r);
    if (!adds) log.warn('receipts.lines off total', { source: src.id, externalId: s.externalId, items: r.items.length, total: r.total_cents });
    const lines = r.items.map((i) => ({ name: i.name, qty: i.qty, unitPriceCents: i.unit_price_cents, lineTotalCents: i.line_total_cents, discountCents: i.discount_cents }));
    if (incomplete != null) {
      if (lines.length) await replaceReceiptItems(db, incomplete, { totalCents: r.total_cents, rawJson: JSON.stringify({ ...r, raw: undefined }), rawSource: r.raw ?? null, status: adds ? 'parsed' : 'needs_review' }, lines);
      else skipped++;
      continue;
    }
    await insertReceipt(db, {
      source, externalId: s.externalId, merchant: r.merchant, store: r.store, purchasedAt: r.purchased_at ?? s.purchasedAt, totalCents: r.total_cents,
      imagePath: null, rawJson: JSON.stringify({ ...r, raw: undefined }), rawSource: r.raw ?? null, status: adds ? 'parsed' : 'needs_review',
    }, lines);
    inserted++;
  }
  return { inserted, skipped };
}

export async function syncReceipts(db: Db, opts: { force: boolean; now: Date; sources?: ReceiptSource[] }): Promise<SyncReceiptsResult> {
  const out: SyncReceiptsResult = {};
  for (const src of opts.sources ?? receiptSources()) {
    if (src.auth === 'none' || src.auth === 'email_api') continue; // photos need no sync; mail has its own step
    if (!(await src.health(db)).loggedIn) continue;
    const row = await getSourceRow(db, src.id);
    const last = row?.lastSync ? Date.parse(row.lastSync) : null;
    if (!opts.force && last != null && opts.now.getTime() - last < SIX_H) continue;
    const since = new Date(last != null ? last - OVERLAP_MS : opts.now.getTime() - FIRST_MS);
    try {
      out[src.id] = await syncOneSource(db, src, since);
      await upsertSourceRow(db, { sourceId: src.id, status: 'ok', lastSync: opts.now.toISOString(), lastError: null, consecutiveFailures: 0 }, opts.now);
    } catch (e) {
      if (e instanceof SourceUnavailable) continue; // its host is not available this run (background, web): skipped, not a failure
      const msg = e instanceof Error ? e.message : String(e);
      const failures = (row?.consecutiveFailures ?? 0) + 1;
      const loggedOut = e instanceof NotLoggedIn;
      // A refused login needs the owner now: it counts as the third failure at once.
      await upsertSourceRow(db, { sourceId: src.id, status: loggedOut ? 'not_logged_in' : 'error', lastError: msg.slice(0, 200), consecutiveFailures: loggedOut ? Math.max(3, failures) : failures }, opts.now);
      log.warn('receipts.sync failed', { source: src.id, failures, msg: msg.slice(0, 120) });
      out[src.id] = { inserted: 0, skipped: 0, error: msg };
    }
  }
  const inserted = Object.values(out).reduce((a, r) => a + r.inserted, 0);
  if (inserted) {
    const classified = await classifyPending(db).catch((e) => { log.warn('receipts.classify failed', String(e).slice(0, 120)); return { receiptIds: [] as number[] }; });
    await checkListsFromReceipts(db, classified.receiptIds, opts.now).catch((e) => log.warn('receipts.listcheck failed', String(e).slice(0, 120)));
    await translateProducts(db).catch((e) => log.warn('receipts.translate failed', String(e).slice(0, 120)));
    await rematchReceipts(db, opts.now).catch((e) => log.warn('receipts.rematch failed', String(e)));
  }
  return out;
}

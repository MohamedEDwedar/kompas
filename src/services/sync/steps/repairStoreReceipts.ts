import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { receiptItems, receipts } from '@/data/schema';
import { replaceReceiptItems } from '@/data/repos/receipts';
import { getSetting, setSetting } from '@/data/repos/settings';
import { receiptSources } from '@/integrations/receipts/registry';
import { allDescriptors } from '@/integrations/receipts/descriptors';
import type { ReceiptSource } from '@/integrations/receipts/source';
import { linesMatchTotal } from '@/integrations/receipts/sanity';
import { NotLoggedIn } from '@/integrations/receipts/source';
import { StoreAuthError, StoreHttpError } from '@/integrations/receipts/storeAuth';
import { log } from '@/lib/log';

// Shops repair (Oct 2026, spec Part 1.6): Lidl receipts stored before the line-grouping fix carry repeated lines; AH ones lack their discounts.
// Once, each stored Lidl and AH receipt is fetched again and its lines replaced; the receipt row, its bank link and match
// stay. A receipt the owner edited (see ownerEdited) keeps its lines and goes to review — its
// needs_review status is the owner's note (Today's "to confirm" count, the receipt review). Resumable by receipt id:
// the progress moves only after a receipt is handled, so a failure or a logged-out store never skips or repeats one.
// Done when every source reached its end while logged in. raw_source is never logged (it can hold payment lines).
export const REPAIR_MARKER = 'receipts.repair.v1';
// One cursor per source: receipt ids are global, so a shared cursor would skip a later source's older receipts.
const PROGRESS = 'receipts.repair.v1.lastId';
// The receipt being replaced right now: if a run stops mid-replace, its lines are old and new together, which must not
// read as an owner edit.
// Receipts handled per call, across sources (AGENTS §7): a store API is slow and unofficial; the cursors resume the rest.
const MAX_PER_RUN = 40;
const REPLACING = 'receipts.repair.v1.replacing';
// The sources to repair are ALL known descriptors (a disabled source with stored rows keeps the marker open) with repairReceipts (their normalisers changed: grouped lines; discounts and deposits).
const repairIds = () => allDescriptors().filter((d) => d.repairReceipts).map((d) => d.id);

// The owner edited a receipt when its stored lines (in id order) differ from the items it was stored with
// (raw_json.items, written by syncReceipts exactly as its lines): another count, or a name or total changed. A
// raw_json that cannot be read counts as edited. kind_source is no signal: old devices' edits carry no mark, and a
// category correction ('manual') is an alias classifyPending applies to the new lines again.
function ownerEdited(rawJson: string | null, stored: { name: string; lineTotalCents: number }[]): boolean {
  let items: unknown;
  try { items = JSON.parse(rawJson ?? '').items; } catch { return true; }
  if (!Array.isArray(items) || items.length !== stored.length) return true;
  return stored.some((l, i) => l.name !== items[i]?.name || l.lineTotalCents !== items[i]?.line_total_cents);
}

// A failed fetch is worth retrying next sync when the store or the session is the problem (logged out, 401/403, 5xx,
// rate limit, network); anything else (a 404, a receipt the normaliser cannot read) never changes, so that receipt is skipped.
function transient(e: unknown): boolean {
  if (e instanceof NotLoggedIn || e instanceof StoreAuthError || e instanceof TypeError) return true;
  return e instanceof StoreHttpError && (e.status >= 500 || [401, 403, 408, 429].includes(e.status));
}

export async function repairStoreReceipts(db: Db, o: { now: Date; sources?: ReceiptSource[] }): Promise<{ repaired: number; flagged: number; skipped: number; done: boolean }> {
  const out = { repaired: 0, flagged: 0, skipped: 0, done: true };
  if ((await getSetting<string>(db, REPAIR_MARKER)) === 'done') return out;
  let budget = MAX_PER_RUN;
  for (const id of repairIds()) {
    const key = `${PROGRESS}.${id}`;
    let lastId = (await getSetting<number>(db, key)) ?? 0;
    const src = (o.sources ?? receiptSources()).find((s) => s.id === id);
    const pending = and(eq(receipts.source, id), gt(receipts.id, lastId));
    const rows = await db.select({ id: receipts.id, externalId: receipts.externalId, rawJson: receipts.rawJson, status: receipts.status }).from(receipts).where(pending).orderBy(asc(receipts.id)).limit(budget + 1);
    if (!rows.length) continue;
    if (rows.length > budget) { out.done = false; rows.length = budget; }
    if (!budget) continue;
    if (!src || !(await src.health(db)).loggedIn) { out.done = false; continue; }
    const lines = new Map<number, { name: string; lineTotalCents: number }[]>();
    for (const l of await db.select({ receiptId: receiptItems.receiptId, name: receiptItems.name, lineTotalCents: receiptItems.lineTotalCents })
      .from(receiptItems).where(inArray(receiptItems.receiptId, rows.map((r) => r.id))).orderBy(asc(receiptItems.id))) {
      (lines.get(l.receiptId) ?? lines.set(l.receiptId, []).get(l.receiptId)!).push(l);
    }
    const interrupted = await getSetting<number>(db, REPLACING);
    for (const r of rows) {
      budget--;
      try {
        if (r.id !== interrupted && ownerEdited(r.rawJson, lines.get(r.id) ?? [])) {
          await db.update(receipts).set({ status: 'needs_review' }).where(eq(receipts.id, r.id));
          out.flagged++;
        } else if (r.externalId) {
          let fresh: Awaited<ReturnType<ReceiptSource['getReceipt']>> | undefined;
          try { fresh = await src.getReceipt(r.externalId); } catch (e) {
            if (transient(e)) throw e;
            log.warn('receipts.repair skipped', { id: r.id, msg: String(e).slice(0, 120) });
            out.skipped++;
          }
          if (fresh) {
            // A confirmed receipt stays confirmed when its new lines add up. A needs_review receipt that reaches this point
            // was not edited (an edit is flagged above, never replaced), and for a store source syncReceipts sets needs_review
            // for one reason only, the sanity check; so when the fresh lines pass it, the reason is gone and 'parsed' is right.
            const status = !linesMatchTotal(fresh) ? 'needs_review' : r.status === 'confirmed' ? 'confirmed' : 'parsed';
            await setSetting(db, REPLACING, r.id);
            await replaceReceiptItems(db, r.id, { totalCents: fresh.total_cents, ...(fresh.store && { store: fresh.store }), rawJson: JSON.stringify({ ...fresh, raw: undefined }), rawSource: fresh.raw ?? null, status },
              fresh.items.map((i) => ({ name: i.name, qty: i.qty, unitPriceCents: i.unit_price_cents, lineTotalCents: i.line_total_cents, discountCents: i.discount_cents })));
            out.repaired++;
          }
        }
        lastId = r.id;
        await setSetting(db, key, lastId);
      } catch (e) {
        log.warn('receipts.repair failed', { id: r.id, msg: String(e).slice(0, 120) });
        out.done = false;
        return out;
      }
    }
  }
  if (out.done) await setSetting(db, REPAIR_MARKER, 'done');
  return out;
}

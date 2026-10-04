import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { receiptItems } from '@/data/schema';
import { insertReceipt, linkReceipt } from '@/data/repos/receipts';
import { subcategoryByName } from '@/data/repos/products';
import { listDebitsAround } from '@/data/repos/transactions';
import type { CapturedImage } from '@/integrations/receipts/capture';
import { parseReceiptImages } from '@/integrations/receipts/vision';
import type { ParsedReceipt } from '@/integrations/receipts/schema';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';
import { classifyItems } from '@/integrations/receipts/classify';
import { validateReceipt } from '@/match/receiptValidate';
import { matchReceipt, MATCH_WINDOW_DAYS } from '@/match/receipt';
import { amsterdamDay } from '@/lib/dates';
import { storeKeyForName } from '@/normalise/merchant';
import { linkAlias } from '@/services/stores/identity';
import { log, safeErr } from '@/lib/log';

export type ScanStep = 'reading' | 'classifying' | 'linking';
/** The owner cancelled while the model was reading: nothing was stored. */
export class PipelineAborted extends Error {
  constructor() { super('scan cancelled'); }
}
export class PipelineError extends Error {
  constructor(public step: ScanStep, public cause: unknown) {
    super(`${step}: ${String(cause)}`);
  }
}

// Phone spec §9 / build spec §27.3: photo(s) → vision JSON → the validation ladder → one receipt row with
// its lines → item classification → matching to the bank debit. Only reading can fail the scan: an
// unavailable classifier leaves items for classifyPending, a missing debit for the rematch step.
export async function runReceiptPipeline(db: Db, images: CapturedImage[], now: Date, onStep: (s: ScanStep) => void, opts: { fetchImpl?: typeof fetch; signal?: AbortSignal } = {}): Promise<{ receiptId: number; status: 'parsed' | 'needs_review'; transactionId: number | null }> {
  onStep('reading');
  const uris = images.map((i) => i.uri);
  let parsed: ParsedReceipt;
  let v;
  try {
    parsed = await parseReceiptImages(db, uris, { fetchImpl: opts.fetchImpl });
    v = validateReceipt(parsed, now, 1);
    if (v.status === 'retry') {
      parsed = await parseReceiptImages(db, uris, { retryHint: v.hint, fetchImpl: opts.fetchImpl });
      v = validateReceipt(parsed, now, 2);
    }
  } catch (e) {
    throw new PipelineError('reading', e);
  }
  if (opts.signal?.aborted) throw new PipelineAborted(); // cancelled while the model read it: no receipt, and no more model calls
  const status = v.status === 'parsed' ? 'parsed' : 'needs_review';
  const reviewLine = v.status === 'needs_review' ? v.lineIndex : undefined;
  const purchasedAt = parsed.purchased_at ?? amsterdamDay(now);
  const { id: receiptId, itemIds } = await insertReceipt(
    db,
    { source: 'photo', merchant: parsed.merchant, store: parsed.store, purchasedAt, totalCents: parsed.total_cents, imagePath: uris[0] ?? null, rawJson: JSON.stringify(parsed), status },
    parsed.items.map((i, n) => ({ name: i.name, qty: i.qty, unitPriceCents: i.unit_price_cents, lineTotalCents: i.line_total_cents, discountCents: i.discount_cents, needsReview: n === reviewLine })),
  );

  onStep('classifying');
  try {
    // Discount and deposit lines never go to the model (§27.4: product null).
    const isDiscount = (i: ParsedReceipt['items'][number]) => i.line_total_cents < 0 || i.discount_cents > 0;
    const korting = await subcategoryByName(db, CATEGORY_KEY.groceries, 'Statiegeld & korting');
    for (const [n, i] of parsed.items.entries()) {
      if (isDiscount(i) && korting != null) await db.update(receiptItems).set({ subcategoryId: korting, itemKind: 'other', kindSource: 'rule' }).where(eq(receiptItems.id, itemIds[n]));
    }
    const lines = parsed.items.flatMap((i, n) => (isDiscount(i) ? [] : [{ receiptItemId: itemIds[n], name: i.name, store: parsed.merchant, priceCents: i.line_total_cents }]));
    await classifyItems(db, lines, opts);
  } catch (e) {
    log.warn('receipt classify failed', safeErr(e)); // the items stay for classifyPending
  }
  await checkListsFromReceipts(db, [receiptId], now).catch((e) => log.warn('list check failed', safeErr(e)));

  onStep('linking');
  const around = await listDebitsAround(db, purchasedAt, MATCH_WINDOW_DAYS);
  const m = matchReceipt({ merchant: parsed.merchant, purchasedAt, totalCents: parsed.total_cents }, around, now);
  if (m.transactionId != null) {
    await linkReceipt(db, receiptId, m.transactionId, m.confidence);
    // Winkels: a name-agreed link makes the receipt's key and the bank row's key one store.
    const tx = around.find((c) => c.id === m.transactionId);
    if (m.confidence === 1 && tx && parsed.merchant.trim()) await linkAlias(db, storeKeyForName(parsed.merchant), tx.merchantKey, now);
  }
  return { receiptId, status, transactionId: m.transactionId };
}

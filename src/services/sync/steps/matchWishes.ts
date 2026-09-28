import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { transactions } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import { linkWishTransaction, listWishes } from '@/data/repos/wishlist';
import { matchWish, wishesWithin, type WishRow } from '@/engine/wishlist';
import { engineFor, jevKey } from '@/integrations/ai/route';
import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import { descriptionSamples, withheldName } from '@/integrations/ai/samples';
import { buildBatch } from '@/integrations/typesafe/batch';
import { systemOne, TypeSafeAuthError, type Answer } from '@/integrations/typesafe/client';
import { BAND_ACT, WISH_MATCH_VERSION, wishQuestion } from '@/services/wishes/wishQuestions';
import { log } from '@/lib/log';

export const WISH_TASK = 'wishMatch';
const eur = (cents: number) => Math.round(cents) / 100;
type TxRow = typeof transactions.$inferSelect;

/**
 * Phase 6b (§15.5): a new debit that pays a parked wish (or one bought by hand, not linked yet) closes it. A shared
 * word between wish and merchant links at once (today's rule). M5 (Jev everywhere): with a TypeSafe key, the debits
 * that pass a wish's amount and date filters without a shared word are asked about in one fan-out request; the
 * likeliest wish at ≥ 0.80 is linked. Without a key, or when Jev fails, today's rule alone.
 */
export async function matchWishes(db: Db, newTransactionIds: number[], now: Date, opts: { fetchImpl?: typeof fetch } = {}): Promise<number> {
  if (!newTransactionIds.length) return 0;
  const open = (await listWishes(db)).filter((w) => w.status === 'parked' || (w.status === 'bought' && w.transactionId == null));
  if (!open.length) return 0;
  const rows = await db.select().from(transactions).where(inArray(transactions.id, newTransactionIds));
  let linked = 0;
  const unsure: TxRow[] = [];
  for (const t of rows) {
    const w = matchWish(open, { id: t.id, amountCents: t.amountCents, displayName: t.displayName ?? t.counterpartyName ?? t.descriptionRaw, bookingDate: t.bookingDate });
    if (!w) {
      if (wishesWithin(open, t).length) unsure.push(t);
      continue;
    }
    await linkWishTransaction(db, w.id, t.id, now);
    open.splice(open.indexOf(w), 1);
    linked++;
  }
  if (unsure.length) linked += await matchWithJev(db, unsure, open, now, opts);
  if (linked) log.info('wishes matched', { linked });
  return linked;
}

async function matchWithJev(db: Db, txs: TxRow[], open: WishRow[], now: Date, opts: { fetchImpl?: typeof fetch }): Promise<number> {
  if ((await engineFor(db, WISH_TASK)) !== 'jev') return 0;
  const key = await jevKey(db);
  if (!key) return 0;
  const pairs = txs.flatMap((t) => {
    // A private person's name never leaves the phone: an `iban:` key's name only with a legal form.
    const name = t.displayName ?? t.counterpartyName;
    const payee = t.merchantKey.startsWith('iban:') && (!name || withheldName(t.merchantKey, name)) ? NAME_WITHHELD : name ?? NAME_WITHHELD;
    const payment = { payee, description: descriptionSamples(t.merchantKey, [{ descriptionRaw: t.descriptionRaw, displayName: name }])[0] ?? '', amount: eur(-t.amountCents), date: t.bookingDate };
    return wishesWithin(open, t).map((w) => ({ t, w, state: { payment, wish: { label: w.label, amount: eur(w.amountCents), parkedOn: w.createdAt.slice(0, 10) } }, questions: (path: string) => ({ [path]: wishQuestion(path) }) }));
  });
  const pathOf = (_: unknown, i: number) => `w${i}`;
  const answers: Record<string, Answer> = {};
  try {
    for (const req of buildBatch(pairs, pathOf)) Object.assign(answers, await systemOne(db, key, req, opts.fetchImpl, { task: WISH_TASK, promptVersion: WISH_MATCH_VERSION }));
  } catch (e) {
    if (e instanceof TypeSafeAuthError) await setSetting(db, 'mailTriage.keyRefused', true);
    log.warn('wishMatch: jev failed', String(e).slice(0, 120));
    return 0;
  }
  const yes = (i: number) => (answers[pathOf(null, i)] as Extract<Answer, { type: 'noul' }> | undefined)?.noul ?? 0;
  let linked = 0;
  for (const t of txs) {
    const best = pairs.map((p, i) => ({ p, v: yes(i) })).filter(({ p, v }) => p.t === t && v >= BAND_ACT && open.includes(p.w)).sort((a, b) => b.v - a.v)[0];
    if (!best) continue;
    await linkWishTransaction(db, best.p.w.id, t.id, now);
    open.splice(open.indexOf(best.p.w), 1);
    linked++;
  }
  return linked;
}

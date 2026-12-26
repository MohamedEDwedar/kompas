import { chunks } from '@/lib/chunk';
import { eq, inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { transactions } from '@/data/schema';
import { closeQuestion, raiseQuestion, saidNoUnder, wishMatchKey, wishMatchPairs, type OpenQuestion } from '@/data/repos/questions';
import { debitsLike, linkWishTransaction, listWishes } from '@/data/repos/wishlist';
import { askedDebits, matchWish, openWishes, wishesWithin, type WishRow } from '@/engine/wishlist';
import { engineFor } from '@/integrations/ai/route';
import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import { descriptionSamples, withheldName } from '@/integrations/ai/samples';
import { band, classifyBatched, partialAnswers, type YesNoAnswer } from '@/integrations/classifier';
import { personNamedKeys } from '@/services/stores/identity';
import { WISH_MATCH_VERSION, wishQuestion } from '@/services/wishes/wishQuestions';
import { amsterdamDay, daysBetween } from '@/lib/dateMath';
import { log } from '@/lib/log';

export const WISH_TASK = 'wishMatch';
const eur = (cents: number) => Math.round(cents) / 100;
type TxRow = typeof transactions.$inferSelect;

/**
 * Phase 6b (§15.5): a new debit that pays a parked wish (or one bought by hand, not linked yet) closes it. A shared
 * word between wish and merchant links at once (today's rule). M5 (Jev everywhere): with a classifier key, the debits
 * that pass a wish's amount and date filters without a shared word are asked about in one fan-out request; the
 * likeliest wish at act (≥ 0.80) is linked; in the ask band the Inbox asks (wish_match_question) and a No is kept.
 * Without a key, or when the classifier fails, today's rule alone. Then the Inbox asks about what still counts twice (askWhatPaid). `onAsked`: a question was raised.
 */
export async function matchWishes(db: Db, newTransactionIds: number[], now: Date, opts: { fetchImpl?: typeof fetch; onAsked?: () => void } = {}): Promise<number> {
  if (!newTransactionIds.length) return 0;
  const open = openWishes(await listWishes(db), amsterdamDay(now));
  if (!open.length) return 0;
  const rows: TxRow[] = [];
  for (const p of chunks(newTransactionIds)) rows.push(...(await db.select().from(transactions).where(inArray(transactions.id, p))));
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
  if (await askWhatPaid(db, now)) opts.onAsked?.();
  if (linked) log.info('wishes matched', { linked });
  return linked;
}

async function matchWithJev(db: Db, txs: TxRow[], open: WishRow[], now: Date, opts: { fetchImpl?: typeof fetch; onAsked?: () => void }): Promise<number> {
  if ((await engineFor(db, WISH_TASK)) !== 'classifier') return 0;
  // A pair the owner said No to is neither asked nor linked again.
  const refused = await saidNoUnder(db, 'wish:');
  const people = await personNamedKeys(db, txs.map((t) => t.merchantKey));
  const pairs = txs.flatMap((t) => {
    // A private person's name never leaves the phone.
    const name = t.displayName ?? t.counterpartyName;
    const payee = !name || withheldName(t.merchantKey, name, people) ? NAME_WITHHELD : name;
    const payment = { payee, description: descriptionSamples(t.merchantKey, [{ descriptionRaw: t.descriptionRaw, displayName: name, counterpartyName: t.counterpartyName }], people)[0] ?? '', amount: eur(-t.amountCents), date: t.bookingDate };
    return wishesWithin(open, t).filter((w) => !refused.has(wishPair(w.id, t.id))).map((w) => ({ t, w, state: { payment, wish: { label: w.label, amount: eur(w.amountCents), parkedOn: w.createdAt.slice(0, 10) } }, questions: (path: string) => ({ [path]: wishQuestion(path) }) }));
  });
  const pathOf = (_: unknown, i: number) => `w${i}`;
  const answers: Record<string, YesNoAnswer> = {};
  try {
    Object.assign(answers, await classifyBatched(db, { task: WISH_TASK, promptVersion: WISH_MATCH_VERSION }, pairs, pathOf, { fetch: opts.fetchImpl }));
  } catch (e) {
    log.warn('wishMatch: jev failed', String(e).slice(0, 120));
    Object.assign(answers, partialAnswers(e));
    if (!Object.keys(answers).length) return 0;
  }
  const yes = (i: number) => answers[pathOf(null, i)]?.yes ?? 0;
  let linked = 0;
  for (const t of txs) {
    const best = pairs.map((p, i) => ({ p, v: yes(i) })).filter(({ p }) => p.t === t && open.includes(p.w)).sort((a, b) => b.v - a.v)[0];
    const b = best ? band(WISH_TASK, best.v) : 'ignore';
    if (b === 'ask') {
      // The ask band asks the owner (wish_match_question): the likeliest wish for this payment, once.
      if (await askOwner(db, best.p.w, { id: t.id, payee: t.displayName ?? t.counterpartyName ?? t.descriptionRaw }, now)) opts.onAsked?.();
    }
    if (b !== 'act') continue;
    await linkWishTransaction(db, best.p.w.id, t.id, now);
    open.splice(open.indexOf(best.p.w), 1);
    linked++;
  }
  return linked;
}

const wishPair = (wishId: number, txId: number) => `${wishId}:${txId}`;
/** `bought`: the owner has marked it already, so Yes only ties the payment to it. */
const askOwner = (db: Db, w: WishRow, t: { id: number; payee: string }, now: Date): Promise<boolean> => raiseQuestion(db, {
  kind: 'wish_match_question', dedupeKey: wishMatchKey(w.id, t.id), pair: `wish:${wishPair(w.id, t.id)}`,
  payload: { wishId: w.id, transactionId: t.id, payee: t.payee, wish: w.label, ...(w.status === 'bought' && { bought: true }) },
}, now);

/**
 * Clarity C7 (C-63): what was marked bought, or has a saving plan, comes off Left to spend until its payment is known. A payment under a name that says nothing of the
 * thing would count beside it, so the Inbox asks: with or without a key, and also about one that was in before the owner marked it. One question at a time for a
 * thing and for a payment, the nearest day first; after a No the next. The price alone never closes anything. Returns how many questions were raised.
 */
export async function askWhatPaid(db: Db, now: Date): Promise<number> {
  const wants = openWishes(await listWishes(db), amsterdamDay(now)).flatMap((w) => { const want = askedDebits(w); return want ? [{ w, want }] : []; });
  if (!wants.length) return 0;
  const pairs = await wishMatchPairs(db), waiting = pairs.filter((p) => p.open);
  const still = wants.filter(({ w }) => !waiting.some((p) => p.wishId === w.id));
  if (!still.length) return 0;
  const debits = await debitsLike(db, still.map((x) => x.want));
  const taken = new Set(waiting.map((p) => p.transactionId)), asked = new Set(pairs.map((p) => wishPair(p.wishId, p.transactionId)));
  let raised = 0;
  for (const { w, want } of still) {
    const far = (day: string) => Math.abs(daysBetween(want.near, day));
    const [t] = debits.filter((d) => !taken.has(d.id) && !asked.has(wishPair(w.id, d.id)) && -d.amountCents >= want.minCents && -d.amountCents <= want.maxCents && d.day >= want.from && (want.to == null || d.day <= want.to))
      .sort((a, b) => far(a.day) - far(b.day) || a.id - b.id);
    if (!t) continue;
    taken.add(t.id);
    if (await askOwner(db, w, t, now)) raised++;
  }
  return raised;
}

/** The owner's answer to wish_match_question: Yes ties a still-open wish to that payment, so it is bought; No keeps the pair, and another payment can be asked about. */
export async function answerWishQuestion(db: Db, q: OpenQuestion, yes: boolean, now: Date): Promise<void> {
  if (yes) {
    const w = (await listWishes(db)).find((x) => x.id === Number(q.payload.wishId));
    const [t] = await db.select({ id: transactions.id }).from(transactions).where(eq(transactions.id, Number(q.payload.transactionId)));
    if (w && t && (w.status === 'parked' || (w.status === 'bought' && w.transactionId == null))) await linkWishTransaction(db, w.id, t.id, now);
  }
  await closeQuestion(db, q, yes, now);
  await askWhatPaid(db, now);
}

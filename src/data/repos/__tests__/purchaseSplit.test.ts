import { eq } from 'drizzle-orm';
import { shareOutbox, shareSplits, transactions } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import type { ChangeRecord } from '@/sharing/records';
import { loadBalance } from '@/sharing/settle';
import { bankRow, NOW, on, receiptToShare, sharePurchase, syncAll, syncBoth, threePhones, twoPhones, type Phone } from '@/sharing/testHelpers';
import { listSplits, loadPurchaseSplit, refundSplit, removeSplit, setSplit } from '../split';
import { categoryIdByKey } from '../categories';
import { getPurchaseByTransaction } from '../purchases';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('@/sharing/testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('@/sharing/testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('@/sharing/testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8 (D-0, D-1): a shared purchase is the split it was shared with and the corrections made since, each on its own day.
const LATER = new Date('2026-10-09T10:00:00Z');
async function shared(o: { sent?: boolean } = {}) {
  const t = await twoPhones();
  const tx = await bankRow(t.a, { day: '2026-10-02', cents: -10000, category: CATEGORY_KEY.groceries });
  const share = await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: 5000 }, day: '2026-10-02' });
  if (o.sent !== false) await syncBoth(t.a, t.b, t.carrier);
  const purchase = (await getPurchaseByTransaction(t.a.db, tx))!.id;
  return { ...t, tx, share, purchase };
}
const rowsOf = async (p: Phone) => (await listSplits(p.db)).map((r) => [r.kind, r.since, r.amountCents, JSON.parse(r.sharesJson!) as Record<string, number>]);
const state = async (p: Phone, purchase: number) => { const s = (await loadPurchaseSplit(p.db, purchase))!; return { cents: s.amountCents, shares: s.shares, others: s.othersCents }; };
const again = (t: Awaited<ReturnType<typeof shared>>, hers: number, now = LATER, cents = 10000) => sharePurchase(t.a, { transactionId: t.tx }, { cents, others: { [t.B]: hers }, day: '2026-10-02' }, now);
const written = async (p: Phone) => (await p.db.select().from(shareOutbox)).map((r) => JSON.parse(r.record) as ChangeRecord);

test('money back is an entry of its own, on its day, in the ratio of the split and with the sign turned; what leaves the phone names no row of mine', async () => {
  const t = await shared();
  expect(await on(t.a, () => refundSplit(t.a.db, { transactionId: t.tx }, { cents: 3001, day: '2026-10-08' }, LATER))).toBe(true);
  expect(await rowsOf(t.a)).toEqual([['purchase', '2026-10-02', 10000, { [t.A]: 5000, [t.B]: 5000 }], ['correction', '2026-10-08', -3001, { [t.A]: -1501, [t.B]: -1500 }]]);
  expect(await state(t.a, t.purchase)).toEqual({ cents: 6999, shares: { [t.A]: 3499, [t.B]: 3500 }, others: 3500 });
  const sent = await written(t.a);
  expect(Object.fromEntries(sent.map((r) => [r.field, r.value]))).toEqual({
    _created: true, kind: 'correction', label: 'Shop', amountCents: -3001, payerId: t.A, mode: 'equal', percents: null, shares: { [t.A]: -1501, [t.B]: -1500 },
    purchaseShareId: (await loadPurchaseSplit(t.a.db, t.purchase))!.base.purchaseShareId, since: '2026-10-08', until: null, cadence: null, dueDay: null, dueMonth: null, categoryKey: CATEGORY_KEY.groceries,
  });
  await syncBoth(t.a, t.b, t.carrier, LATER);
  expect(await rowsOf(t.b)).toEqual(await rowsOf(t.a));
});

test('more than is left comes back once: all of it, to the cent, also with three members and a cent that does not divide', async () => {
  const t = await threePhones();
  const tx = await bankRow(t.a, { day: '2026-10-02', cents: -10001, category: CATEGORY_KEY.groceries });
  await sharePurchase(t.a, { transactionId: tx }, { cents: 10001, others: { [t.B]: 3334, [t.C]: 3333 }, day: '2026-10-02' });
  await syncAll(t.phones, t.carrier);
  const back = (cents: number) => on(t.a, () => refundSplit(t.a.db, { transactionId: tx }, { cents, day: '2026-10-08' }, LATER));
  expect([await back(1), await back(5000), await back(9000), await back(1)]).toEqual([true, true, true, false]);
  expect((await loadPurchaseSplit(t.a.db, (await getPurchaseByTransaction(t.a.db, tx))!.id))!).toMatchObject({ amountCents: 0, shares: { [t.A]: 0, [t.B]: 0, [t.C]: 0 }, othersCents: 0 });
  await syncAll(t.phones, t.carrier, LATER);
  for (const p of t.phones) expect((await on(p, () => loadBalance(p.db, LATER)))!.balanceCents).toBe(0);
});

test('a refund of a purchase that is not shared, or no longer, is no entry; a day that cannot be is today', async () => {
  const t = await shared();
  const plain = await bankRow(t.a, { day: '2026-10-03', cents: -2000, category: CATEGORY_KEY.groceries });
  const { receiptId } = await receiptToShare(t.a, { day: '2026-10-03', cents: 2000 });
  expect(await on(t.a, () => refundSplit(t.a.db, { transactionId: plain }, { cents: 2000, day: '2026-10-08' }, LATER))).toBe(false);
  expect(await on(t.a, () => refundSplit(t.a.db, { receiptId }, { cents: 2000, day: '2026-10-08' }, LATER))).toBe(false);
  expect(await on(t.a, () => refundSplit(t.a.db, { transactionId: t.tx }, { cents: 1000, day: '2026-02-31' }, LATER))).toBe(true);
  expect((await rowsOf(t.a)).map((r) => r[1])).toEqual(['2026-10-02', '2026-10-09']);
  await on(t.a, () => removeSplit(t.a.db, t.share, LATER));
  expect(await on(t.a, () => refundSplit(t.a.db, { transactionId: t.tx }, { cents: 1000, day: '2026-10-09' }, LATER))).toBe(false);
});

test('a change that nobody has seen, made the same day, is made in place; seen or on a later day it is an entry', async () => {
  const t = await shared({ sent: false });
  await again(t, 4000, NOW);
  expect(await rowsOf(t.a)).toEqual([['purchase', '2026-10-02', 10000, { [t.A]: 6000, [t.B]: 4000 }]]);
  await again(t, 3000); // five days later, still not sent: her phone has not counted it, mine has
  expect((await rowsOf(t.a)).slice(1)).toEqual([['correction', '2026-10-09', 0, { [t.A]: 1000, [t.B]: -1000 }]]);
  await again(t, 3000);
  expect(await rowsOf(t.a)).toHaveLength(2); // the same again changes nothing
  await syncBoth(t.a, t.b, t.carrier, LATER);
  await again(t, 5000);
  expect(await rowsOf(t.a)).toHaveLength(3);
  await syncBoth(t.a, t.b, t.carrier, LATER);
  for (const p of [t.a, t.b]) expect((await on(p, () => loadBalance(p.db, LATER)))!.rows[0].cents).toBe(p === t.a ? 5000 : -5000);
});

test('no longer shared: gone without a trace while nobody has seen it, else what she has goes back on that day; shared again it is the same purchase', async () => {
  const fresh = await shared({ sent: false });
  await on(fresh.a, () => removeSplit(fresh.a.db, fresh.share, NOW));
  expect(await rowsOf(fresh.a)).toEqual([]);
  const t = await shared();
  await on(t.a, () => removeSplit(t.a.db, t.share, LATER));
  await on(t.a, () => removeSplit(t.a.db, t.share, LATER)); // twice is once
  expect((await rowsOf(t.a)).slice(1)).toEqual([['correction', '2026-10-09', 0, { [t.A]: 5000, [t.B]: -5000 }]]);
  expect(await state(t.a, t.purchase)).toEqual({ cents: 10000, shares: { [t.A]: 10000, [t.B]: 0 }, others: 0 });
  await syncBoth(t.a, t.b, t.carrier, LATER);
  const view = (await on(t.b, () => loadBalance(t.b.db, LATER)))!;
  expect([view.rows[0].cents, view.entries, view.purchaseCount]).toEqual([0, [], 0]);
  await again(t, 2500);
  expect(await state(t.a, t.purchase)).toEqual({ cents: 10000, shares: { [t.A]: 7500, [t.B]: 2500 }, others: 2500 });
});

test('the balance lists a purchase as it stands, with its corrections in it', async () => {
  const t = await shared();
  await on(t.a, () => refundSplit(t.a.db, { transactionId: t.tx }, { cents: 4000, day: '2026-10-08' }, LATER));
  await syncBoth(t.a, t.b, t.carrier, LATER);
  const v = (await on(t.b, () => loadBalance(t.b.db, LATER)))!;
  expect(v.entries).toMatchObject([{ kind: 'purchase', day: '2026-10-02', amountCents: 6000, shares: { [t.A]: 3000, [t.B]: 3000 } }]);
  expect([v.yourShareCents, v.periodTotalCents, v.purchaseCount]).toEqual([3000, 6000, 1]);
});

test('the category of the payment changes in place, on the corrections too, and travels; the money does not move', async () => {
  const t = await shared();
  await on(t.a, () => refundSplit(t.a.db, { transactionId: t.tx }, { cents: 4000, day: '2026-10-08' }, LATER));
  await t.a.db.update(transactions).set({ categoryId: (await categoryIdByKey(t.a.db, CATEGORY_KEY.clothing))! }).where(eq(transactions.id, t.tx));
  await syncBoth(t.a, t.b, t.carrier, LATER);
  for (const p of [t.a, t.b]) expect((await listSplits(p.db)).map((r) => [r.kind, r.categoryKey])).toEqual([['purchase', CATEGORY_KEY.clothing], ['correction', CATEGORY_KEY.clothing]]);
});

test('a split keeps its payer: another one would be refused by every other phone', async () => {
  const t = await shared();
  await expect(on(t.a, () => setSplit(t.a.db, { kind: 'purchase', attachedId: t.purchase, label: 'Shop', amountCents: 10000, payerId: t.B, mode: 'equal', shares: { [t.A]: 5000, [t.B]: 5000 }, purchaseShareId: 'd'.repeat(32) }, LATER))).rejects.toThrow('split: payer');
  expect((await t.a.db.select().from(shareSplits).where(eq(shareSplits.shareId, t.share)))[0].payerId).toBe(t.A);
});

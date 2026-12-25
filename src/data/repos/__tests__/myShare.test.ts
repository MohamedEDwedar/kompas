import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { commitments, categories, liabilities, liabilityPurchases, purchases, receipts, shareMembers, shareSettlements, shareSplits, transactions } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { leaveHousehold } from '@/sharing/household';
import { randomHex } from '@/sharing/repo';
import { loadBalance } from '@/sharing/settle';
import { bankRow, NOW, on, receiptToShare, seedPhone, sharePurchase, syncBoth, twoPhones, type Phone } from '@/sharing/testHelpers';
import { shareDeltas, shareDeltasJson, type ShareDelta } from '../myShare';
import { ensurePurchaseForTransaction, getPurchaseByTransaction } from '../purchases';
import { deleteSplit, recordSettlement, setSplit } from '../split';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('@/sharing/testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('@/sharing/testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('@/sharing/testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8, Task 1. "Me" is a (Sam), b is Sara. The numbers of the cases are those of the stage's amendments, part 0.3.
const FROM = '2026-10-01', TO = '2026-12-31';
const { groceries, clothing, other, transfer, refund, income, outstanding, housing } = CATEGORY_KEY;
type Two = Awaited<ReturnType<typeof twoPhones>>;

const deltas = (p: Phone, from = FROM, to = TO): Promise<ShareDelta[]> => on(p, () => shareDeltas(p.db, from, to));
/**
 * What counts for the owner of this phone: the rows of the variable categories and of Refund (an order paid later on its own day, as its
 * budget counts it), with the corrections those rows would have taken.
 */
async function counts(p: Phone, from = FROM, to = TO): Promise<number> {
  const [[bank]] = (await p.db.values<[number]>(sql`select coalesce(-sum(t.amount_cents), 0) from transactions t join categories k on k.id = t.category_id
    where (k.kind = 'variable' or k.key = ${refund}) and t.commitment_id is null and t.booking_date >= ${from} and t.booking_date <= ${to}`)) as unknown as [number][];
  return Number(bank) + (await deltas(p, from, to)).filter((d) => (d.variable || d.categoryKey === refund) && !d.fixedCost).reduce((a, d) => a + d.cents, 0);
}
/** What this phone says the other one owes (below zero: what I owe). */
const owed = async (p: Phone, now = NOW): Promise<number> => (await on(p, () => loadBalance(p.db, now)))!.rows[0]?.cents ?? 0;
const sync = (t: Two, now = NOW) => syncBoth(t.a, t.b, t.carrier, now);

/** `from` paid `to`: a credit there, which that phone records and links, and a debit here, linked too. The rows are filed as told (a rule or the AI did it). */
async function settleUp(t: Two, from: Phone, to: Phone, cents: number, o: { day?: string; credit?: string | null; debit?: string | null; now?: Date } = {}): Promise<{ credit: number; debit: number }> {
  const { day = '2026-10-04', credit: creditIn = groceries, debit: debitIn = other, now = NOW } = o;
  const credit = await bankRow(to, { day, cents, category: creditIn });
  const debit = await bankRow(from, { day, cents: -cents, category: debitIn });
  const id = await on(to, () => recordSettlement(to.db, { fromId: from.memberId!, toId: to.memberId!, amountCents: cents, day }, now));
  await to.db.update(shareSettlements).set({ transactionId: credit }).where(eq(shareSettlements.id, id));
  await sync(t, now);
  const { shareId } = (await to.db.select().from(shareSettlements).where(eq(shareSettlements.id, id)))[0];
  await from.db.update(shareSettlements).set({ transactionId: debit }).where(eq(shareSettlements.shareId, shareId!));
  return { credit, debit };
}
/** Case 1: I paid € 100 of groceries and Sara owes me half. */
async function case1() {
  const t = await twoPhones();
  const tx = await bankRow(t.a, { day: '2026-10-02', cents: -10000, category: groceries });
  const share = await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: 5000 }, day: '2026-10-02' });
  await sync(t);
  return { ...t, tx, share };
}

describe('the cases', () => {
  test('1: I pay € 100 of groceries: € 50 counts here and € 50 there, and she owes me 50', async () => {
    const t = await case1();
    expect(await deltas(t.a)).toEqual([{ day: '2026-10-02', categoryKey: groceries, variable: true, fixedCost: false, payLater: false, debit: true, cents: -5000, transactionId: t.tx }]);
    expect(await deltas(t.b)).toEqual([{ day: '2026-10-02', categoryKey: groceries, variable: true, fixedCost: false, payLater: false, debit: true, cents: 5000, transactionId: null }]);
    expect([await counts(t.a), await counts(t.b)]).toEqual([5000, 5000]);
    expect([await owed(t.a), await owed(t.b)]).toEqual([5000, -5000]);
  });

  test('2: Sara pays me the 50: it counts on neither phone, whatever the two rows were filed under', async () => {
    const t = await case1();
    const { credit, debit } = await settleUp(t, t.b, t.a, 5000);
    expect((await deltas(t.a)).find((d) => d.transactionId === credit)).toEqual({ day: '2026-10-04', categoryKey: groceries, variable: true, fixedCost: false, payLater: false, debit: false, cents: 5000, transactionId: credit });
    expect((await deltas(t.b)).find((d) => d.transactionId === debit)).toEqual({ day: '2026-10-04', categoryKey: other, variable: true, fixedCost: false, payLater: false, debit: true, cents: -5000, transactionId: debit });
    expect([await counts(t.a), await counts(t.b)]).toEqual([5000, 5000]);
    expect([await owed(t.a), await owed(t.b)]).toEqual([0, 0]);
    // a row nobody linked is spending until it is: too low, never too high
    await t.b.db.update(shareSettlements).set({ transactionId: null });
    expect(await counts(t.b)).toBe(10000);
  });

  test('3: settled, then refunded in full: nothing counts on either phone and I owe her the 50', async () => {
    const t = await case1();
    await settleUp(t, t.b, t.a, 5000);
    await bankRow(t.a, { day: '2026-10-09', cents: 10000, category: refund });
    await on(t.a, () => deleteSplit(t.a.db, t.share, NOW));
    await sync(t);
    expect([await counts(t.a), await counts(t.b)]).toEqual([0, 0]);
    expect([await owed(t.a), await owed(t.b)]).toEqual([-5000, 5000]);
  });

  test('4: € 40 of it refunded and the split lowered with it: 30 and 30, and she owes 30', async () => {
    const t = await case1();
    await bankRow(t.a, { day: '2026-10-09', cents: 4000, category: groceries });
    await sharePurchase(t.a, { transactionId: t.tx }, { cents: 6000, others: { [t.B]: 3000 }, day: '2026-10-02' });
    await sync(t);
    expect([await counts(t.a), await counts(t.b)]).toEqual([3000, 3000]);
    expect(await owed(t.a)).toBe(3000);
    expect((await deltas(t.a)).map((d) => d.cents)).toEqual([-3000]); // the credit itself counts in full, on its own day
  });

  test('5: an order of € 309 paid later in three parts: her 154,50 counts on the order day, mine is marked as the order\'s own row', async () => {
    const t = await twoPhones();
    const tx = await order(t.a, { day: '2026-10-05', cents: 30900 });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 30900, others: { [t.B]: 15450 }, day: '2026-10-05', category: clothing });
    await sync(t);
    expect(await deltas(t.a)).toEqual([{ day: '2026-10-05', categoryKey: clothing, variable: true, fixedCost: false, payLater: true, debit: true, cents: -15450, transactionId: tx }]);
    expect(await deltas(t.b)).toMatchObject([{ day: '2026-10-05', categoryKey: clothing, payLater: false, cents: 15450 }]);
    expect(await owed(t.a)).toBe(15450);
  });

  test('6 and 7: a shared fixed cost, monthly or yearly, is not read here: its share is counted where the fixed costs are', async () => {
    const t = await twoPhones();
    const categoryId = (await t.a.db.select().from(categories).where(eq(categories.key, housing)))[0].id;
    for (const [label, amountCents, cadence, dueMonth] of [['Rent', 99000, 'monthly', null], ['Water levy', 24000, 'yearly', 10]] as const) {
      const [{ id }] = await t.a.db.insert(commitments).values({ label, amountCents, cadence, dueDay: 1, dueMonth, categoryId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
      await bankRow(t.a, { day: '2026-10-01', cents: -amountCents, category: housing, commitmentId: id });
      await on(t.a, () => setSplit(t.a.db, { kind: 'commitment', attachedId: id, label, amountCents, payerId: t.A, mode: 'equal', since: '2026-10-01', cadence, dueDay: 1, dueMonth, categoryKey: housing }, NOW));
    }
    await sync(t);
    expect([await deltas(t.a), await deltas(t.b)]).toEqual([[], []]);
    expect(await owed(t.a)).toBe(49500 + 12000);
  });

  test('8: € 100 of which € 30 is only mine: 65 and 35', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-02', cents: -10000, category: groceries });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: 3500 }, day: '2026-10-02' });
    await sync(t);
    expect([await counts(t.a), await counts(t.b), await owed(t.a)]).toEqual([6500, 3500, 3500]);
  });

  test('9: a receipt of € 90 shared at the till, its debit two days later: first nothing here, then 45; on that debit it is the same purchase', async () => {
    const t = await twoPhones();
    const { receiptId, purchaseId } = await receiptToShare(t.a, { day: '2026-10-02', cents: 9000 });
    await sharePurchase(t.a, { purchaseId }, { cents: 9000, others: { [t.B]: 4500 }, day: '2026-10-02' });
    await sync(t);
    expect(await deltas(t.a)).toEqual([]);
    expect([await counts(t.a), await counts(t.b), await owed(t.a)]).toEqual([0, 4500, 4500]);
    const tx = await bankRow(t.a, { day: '2026-10-04', cents: -9000, category: groceries });
    await t.a.db.update(receipts).set({ transactionId: tx }).where(eq(receipts.id, receiptId));
    expect(await deltas(t.a)).toMatchObject([{ day: '2026-10-04', cents: -4500, transactionId: tx }]);
    expect([await counts(t.a), await counts(t.b), await owed(t.a)]).toEqual([4500, 4500, 4500]);
    expect(await getPurchaseByTransaction(t.a.db, tx)).toEqual({ id: purchaseId });
    expect(await ensurePurchaseForTransaction(t.a.db, tx, NOW)).toBe(purchaseId);
    expect(await t.a.db.select().from(purchases)).toHaveLength(1);
  });

  // The day it arrived, for a period that was closed by then, comes with `counted_on` (P-10): a later step.
  test('10: what Sara paid counts here on the day she bought it, and in that period only', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.b, { day: '2026-10-22', cents: -10000, category: groceries });
    await sharePurchase(t.b, { transactionId: tx }, { cents: 10000, others: { [t.A]: 5000 }, day: '2026-10-22' });
    await sync(t);
    expect(await deltas(t.a, '2026-09-24', '2026-10-22')).toMatchObject([{ day: '2026-10-22', cents: 5000 }]);
    expect(await deltas(t.a, '2026-10-22', '2026-10-23')).toHaveLength(1);
    expect(await deltas(t.a, '2026-10-23', '2026-11-23')).toEqual([]);
    expect(await owed(t.a)).toBe(-5000);
  });

  test('11: € 500 a month from Sara, linked: taken out of the category it was filed under, on both phones', async () => {
    const t = await twoPhones();
    const { credit, debit } = await settleUp(t, t.b, t.a, 50000, { credit: income, debit: housing });
    expect(await deltas(t.a)).toEqual([{ day: '2026-10-04', categoryKey: income, variable: false, fixedCost: false, payLater: false, debit: false, cents: 50000, transactionId: credit }]);
    expect(await deltas(t.b)).toEqual([{ day: '2026-10-04', categoryKey: housing, variable: false, fixedCost: false, payLater: false, debit: true, cents: -50000, transactionId: debit }]);
    expect([await counts(t.a), await counts(t.b)]).toEqual([0, 0]);
  });
  // 12 (a wish the partner marked bought) holds no split and no settle-up: it is decided in the wishes, not here.

  test('13: one joint account in both phones: it cannot be told apart, so it counts € 100 and € 50 there', async () => {
    const t = await case1();
    await bankRow(t.b, { day: '2026-10-02', cents: -10000, category: groceries });
    expect([await counts(t.a), await counts(t.b), await owed(t.a)]).toEqual([5000, 15000, 5000]);
  });

  test('14: Sara leaves: here the past stays as it was; there her own purchases are whole again, mine are gone and her payment to me counts', async () => {
    const t = await case1();
    const hers = await bankRow(t.b, { day: '2026-10-03', cents: -6000, category: groceries });
    await sharePurchase(t.b, { transactionId: hers }, { cents: 6000, others: { [t.A]: 3000 }, day: '2026-10-03' });
    await sync(t);
    await settleUp(t, t.b, t.a, 1000);
    expect([await counts(t.a), await counts(t.b)]).toEqual([8000, 8000]);
    await on(t.b, () => leaveHousehold(t.b.db, NOW, t.carrier));
    await sync(t);
    expect((await t.a.db.select().from(shareMembers).where(eq(shareMembers.id, t.B)))[0].removedAt).not.toBeNull();
    expect(await counts(t.a)).toBe(8000);
    expect(await owed(t.a)).toBe(1000); // what she still owes stays
    expect(await deltas(t.b)).toEqual([]);
    expect(await counts(t.b)).toBe(6000 + 1000);
  });

  test('15: "Reset transactions" and an import: nothing here while the row is away, and as before once the purchase has it again', async () => {
    const t = await case1();
    await t.a.db.update(purchases).set({ transactionId: null });
    await t.a.db.delete(transactions);
    expect([await deltas(t.a), await counts(t.a), await owed(t.a)]).toEqual([[], 0, 5000]);
    const again = await bankRow(t.a, { day: '2026-10-02', cents: -10000, category: groceries });
    await t.a.db.update(purchases).set({ transactionId: again });
    expect([await counts(t.a), await owed(t.a)]).toEqual([5000, 5000]);
  });
});

/** An order paid later as the app books it: its own row, which never left the account, and the debt that points at it. */
async function order(p: Phone, o: { day: string; cents: number }): Promise<number> {
  const tx = await bankRow(p, { day: o.day, cents: -o.cents, category: clothing, source: 'manual' });
  const [{ id }] = await p.db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 0, currentBalanceCents: o.cents, updatedAt: 't' }).returning({ id: liabilities.id });
  await p.db.insert(liabilityPurchases).values({ liabilityId: id, merchant: 'Shop', amountCents: o.cents, plan: 'in_3', instalments: 3, remainingCents: o.cents, source: 'manual', transactionId: tx, createdAt: 't' });
  return tx;
}

describe('the reader', () => {
  const raw = async (p: Phone) => ((await p.db.values<[unknown]>(sql`select ${shareDeltasJson(FROM, TO)}`)) as unknown as [unknown][])[0][0];

  test('no household, a household without a split, and one with a fixed cost only: null, and no corrections', async () => {
    const alone: Phone = { ...makeTestDb(), store: new Map() };
    await seedPhone(alone);
    expect([await raw(alone), await deltas(alone)]).toEqual([null, []]);
    const t = await twoPhones();
    expect([await raw(t.a), await deltas(t.a)]).toEqual([null, []]);
    await on(t.a, () => setSplit(t.a.db, { kind: 'commitment', attachedId: 7, label: 'Rent', amountCents: 99000, payerId: t.A, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 1, categoryKey: housing }, NOW));
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 500, day: '2026-10-04' }, NOW)); // cash: no bank row
    expect([await raw(t.a), await deltas(t.a)]).toEqual([null, []]);
  });

  test('it starts at the splits and the settle-ups: no bank row, receipt or purchase is scanned for it', async () => {
    const t = await case1();
    await settleUp(t, t.b, t.a, 5000);
    const plan = ((await t.a.db.values<[number, number, number, string]>(sql`explain query plan select ${shareDeltasJson(FROM, TO)}`)) as unknown as [number, number, number, string][]).map((r) => r[3]);
    expect(plan.filter((x) => /^SEARCH t\b/.test(x))).toHaveLength(2); // by primary key, from the split and from the settle-up
    expect(plan.filter((x) => /^SCAN (t|p|r|transactions|purchases|receipts)\b/.test(x))).toEqual([]);
  });

  test('the bank row\'s own day and category count for the payer, whatever the split says; the first and the last day are in', async () => {
    const t = await case1();
    const clothes = (await t.a.db.select().from(categories).where(eq(categories.key, clothing)))[0].id;
    await t.a.db.update(transactions).set({ categoryId: clothes, bookingDate: '2026-10-06' }).where(eq(transactions.id, t.tx));
    expect(await deltas(t.a, '2026-10-06', '2026-10-06')).toMatchObject([{ day: '2026-10-06', categoryKey: clothing }]);
    expect(await deltas(t.a, '2026-10-01', '2026-10-05')).toEqual([]);
    expect(await deltas(t.a, '2026-10-07', '2026-10-31')).toEqual([]);
  });

  test('a debit of a fixed cost, and one nobody has filed, say so: no reader of the variable spend takes them', async () => {
    const t = await case1();
    await t.a.db.update(transactions).set({ categoryId: null }).where(eq(transactions.id, t.tx));
    expect(await deltas(t.a)).toMatchObject([{ categoryKey: '', variable: false, fixedCost: false, cents: -5000 }]);
    const groceriesId = (await t.a.db.select().from(categories).where(eq(categories.key, groceries)))[0].id;
    const [{ id }] = await t.a.db.insert(commitments).values({ label: 'Box', amountCents: 10000, cadence: 'monthly', dueDay: 2, categoryId: groceriesId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
    await t.a.db.update(transactions).set({ categoryId: groceriesId, commitmentId: id }).where(eq(transactions.id, t.tx));
    expect(await deltas(t.a)).toMatchObject([{ categoryKey: groceries, variable: true, fixedCost: true }]);
  });

  test('what the others owe is at most what was paid, also when two splits stand for one row', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-02', cents: -6000, category: groceries });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: 8000 }, day: '2026-10-02' });
    expect((await deltas(t.a)).map((d) => d.cents)).toEqual([-6000]);
    await sharePurchase(t.a, { transactionId: tx }, { cents: 6000, others: { [t.B]: 4000 }, day: '2026-10-02' });
    const { purchaseId } = await receiptToShare(t.a, { day: '2026-10-02', cents: 6000, transactionId: tx });
    await sharePurchase(t.a, { purchaseId }, { cents: 6000, others: { [t.B]: 3000 }, day: '2026-10-02' });
    expect((await deltas(t.a)).map((d) => d.cents)).toEqual([-4000, -2000]);
  });

  test('a debit whose receipt was shared is found through it, and before a purchase that is not shared', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-02', cents: -6000, category: groceries });
    const plain = await ensurePurchaseForTransaction(t.a.db, tx, NOW);
    expect(await getPurchaseByTransaction(t.a.db, tx)).toEqual({ id: plain });
    const { purchaseId } = await receiptToShare(t.a, { day: '2026-10-02', cents: 6000, transactionId: tx });
    expect(await getPurchaseByTransaction(t.a.db, tx)).toEqual({ id: plain }); // neither is shared: the debit's own
    await sharePurchase(t.a, { purchaseId }, { cents: 6000, others: { [t.B]: 3000 }, day: '2026-10-02' });
    expect(await getPurchaseByTransaction(t.a.db, tx)).toEqual({ id: purchaseId });
  });

  test('a purchase from the partner without a category, or with one this phone does not know, is spending in no category', async () => {
    const t = await twoPhones();
    for (const category of [null, 'zeilen']) {
      const tx = await bankRow(t.b, { day: '2026-10-02', cents: -2000, category: groceries });
      await sharePurchase(t.b, { transactionId: tx }, { cents: 2000, others: { [t.A]: 1000 }, day: '2026-10-02', category });
    }
    await sync(t);
    const none = { day: '2026-10-02', categoryKey: '', variable: true, fixedCost: false, payLater: false, debit: true, cents: 1000, transactionId: null };
    expect(await deltas(t.a)).toEqual([none, none]);
  });

  test('a purchase from the partner that names no day counts on the Amsterdam day it was written here, as the balance dates it', async () => {
    const t = await twoPhones();
    await t.a.db.insert(shareSplits).values({ shareId: randomHex(16), kind: 'purchase', label: 'Shop', amountCents: 2000, payerId: t.B, mode: 'equal', sharesJson: JSON.stringify({ [t.A]: 1000, [t.B]: 1000 }), since: null, categoryKey: groceries, updatedAt: '2026-10-05T22:30:00.000Z' });
    expect((await deltas(t.a, '2026-10-06', '2026-10-06')).map((d) => d.day)).toEqual(['2026-10-06']); // 00:30 on the 6th
    expect(await deltas(t.a, '2026-10-05', '2026-10-05')).toEqual([]);
  });

  test('a split that says nothing about me, or whose shares cannot be read, corrects nothing', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-02', cents: -2000, category: groceries });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 2000, others: { [t.B]: 0 }, day: '2026-10-02' });
    expect(await deltas(t.a)).toEqual([]);
    for (const sharesJson of ['not json', '[]', null]) {
      await t.a.db.update(shareSplits).set({ sharesJson });
      expect(await deltas(t.a)).toEqual([]);
    }
  });
});

// The two checks of the stage (amendments 0.2): every cent counts in exactly one place, and what I lent is what the balance says.
describe('both phones together, over random purchases, refunds and settle-ups', () => {
  /** Mulberry32: the same run for the same seed. */
  function random(seed: number) {
    let a = seed;
    const next = () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
    return { int, chance: (p: number) => next() < p, pick: <T,>(xs: readonly T[]): T => xs[int(0, xs.length - 1)], day: () => `2026-10-${String(int(1, 31)).padStart(2, '0')}` };
  }
  /** What left the account: the bank's rows (an order paid later never did, its parts do). */
  const left = async (p: Phone) => Number(((await p.db.values<[number]>(sql`select coalesce(-sum(amount_cents), 0) from transactions where source <> 'manual'`)) as unknown as [number][])[0][0]);

  test.each([1, 2, 3, 4, 5, 6])('seed %s', async (seed) => {
    const r = random(seed);
    const t = await twoPhones();
    const phones = [t.a, t.b] as const;
    interface Buy { payer: Phone; other: string; left: number; theirs: number; on: { transactionId: number } | { purchaseId: number }; share: string | null; day: string; bank: boolean }
    const buys: Buy[] = [];
    let paid = 0, refunded = 0, refunds = 0, settled = 0;
    let now = NOW;
    const spendIn = [groceries, clothing, other] as const;

    const buy = async () => {
      const payer = r.pick(phones), cents = r.int(1, 30000), day = r.day(), category = r.pick(spendIn), how = r.pick(['debit', 'debit', 'receipt', 'order'] as const);
      const b: Buy = { payer, other: payer === t.a ? t.B : t.A, left: cents, theirs: r.chance(0.8) ? r.int(0, cents) : 0, on: { transactionId: 0 }, share: null, day, bank: how !== 'order' };
      const shared = r.chance(0.8);
      const share = async () => { if (shared) b.share = await sharePurchase(payer, b.on, { cents, others: { [b.other]: b.theirs }, day, category }, now); else b.theirs = 0; };
      paid += cents;
      if (how === 'receipt') {
        const { receiptId, purchaseId } = await receiptToShare(payer, { day, cents });
        b.on = { purchaseId };
        await share(); // at the till: the debit comes after it
        const tx = await bankRow(payer, { day, cents: -cents, category });
        await payer.db.update(receipts).set({ transactionId: tx }).where(eq(receipts.id, receiptId));
      } else {
        b.on = { transactionId: how === 'order' ? await order(payer, { day, cents }) : await bankRow(payer, { day, cents: -cents, category }) };
        await share();
        const third = Math.floor(cents / 3);
        if (how === 'order') for (const part of [third, third, cents - 2 * third]) if (part) await bankRow(payer, { day: '2026-11-05', cents: -part, category: outstanding });
      }
      buys.push(b);
    };
    /** Money back, and the split lowered in the same ratio; a full one takes it away. */
    const giveBack = async () => {
      const open = buys.filter((b) => b.left > 0 && b.bank);
      if (!open.length) return;
      const b = r.pick(open), cents = r.chance(0.4) ? b.left : r.int(1, b.left);
      await bankRow(b.payer, { day: r.day(), cents, category: r.pick([refund, groceries]) });
      const rest = b.left - cents, theirs = Math.round((b.theirs * rest) / b.left);
      if (b.share && !rest) { await on(b.payer, () => deleteSplit(b.payer.db, b.share!, now)); b.share = null; }
      else if (b.share) await sharePurchase(b.payer, b.on, { cents: rest, others: { [b.other]: theirs }, day: b.day }, now);
      Object.assign(b, { left: rest, theirs });
      refunded += cents; refunds++;
    };
    const settle = async () => {
      await sync(t, now);
      const bal = await owed(t.a, now);
      if (!bal) return;
      const [from, to] = bal > 0 ? [t.b, t.a] : [t.a, t.b];
      const cents = r.chance(0.5) ? Math.abs(bal) : r.int(1, 2 * Math.abs(bal)); // also less than owed, and more
      const file = () => r.pick([groceries, other, transfer, refund, income, null]);
      await settleUp(t, from, to, cents, { day: r.day(), credit: file(), debit: file(), now });
      settled++;
    };

    for (let i = 1; i <= 40; i++) {
      now = new Date(now.getTime() + 60_000);
      await r.pick([buy, buy, giveBack, settle])();
      if (i % 8) continue;
      await sync(t, now);
      const [a, b] = [await counts(t.a), await counts(t.b)];
      expect(a + b).toBe(paid - refunded);
      expect((await left(t.a)) - a).toBe(await owed(t.a, now));
      expect((await left(t.b)) - b).toBe(await owed(t.b, now));
      expect(await owed(t.a, now)).toBe(-(await owed(t.b, now)) + 0);
    }
    expect([buys.length > 10, refunds > 2, settled > 2]).toEqual([true, true, true]); // the run held something of each
  }, 60_000);
});

import { eq } from 'drizzle-orm';
import { seedTaxonomy } from '@/data/seed';
import { categories, commitments, incomeSources, purchases, receipts, transactions } from '@/data/schema';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { listSettlements, recordSettlement, setSplit } from '@/data/repos/split';
import { EARLY, NOW, on, pair2, syncBoth, type Phone } from '../testHelpers';
import { ensurePurchaseForTransaction } from '@/data/repos/purchases';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import type { SettleCredit } from '@/data/repos/settleRows';
import { balanceEntries, buildBalance, loadBalance, proposeCredits, rowsAfter } from '../settle';
import { settleStep } from '../settleUp';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

const rent = (p: Phone, over = {}) => ({ kind: 'commitment' as const, attachedId: 7, label: 'Rent', amountCents: 120000, payerId: p.memberId!, mode: 'equal' as const, since: '2026-10-01', cadence: 'monthly' as const, dueDay: 1, dueMonth: null, categoryKey: 'wonen', ...over });
const balanceRows = async (p: Phone, now = NOW) => (await on(p, () => loadBalance(p.db, now)))!.rows;
const owed = async (p: Phone, id: string) => (await balanceRows(p)).find((r) => r.memberId === id)!.cents;

async function pairedWithRentOwing() {
  const t = await pair2([], EARLY);
  await on(t.a, () => setSplit(t.a.db, rent(t.a), NOW)); // a paid 1200 rent 50/50: b owes a 600
  await syncBoth(t.a, t.b, t.carrier);
  for (const p of [t.a, t.b]) await seedTaxonomy(p.db);
  const accountId = await upsertAccount(t.a.db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const accountB = await upsertAccount(t.b.db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  let n = 0;
  const insertBankRow = async (db: Phone['db'], r: { bookingDate: string; amountCents: number; counterpartyName?: string } & Partial<typeof transactions.$inferInsert>) => {
    const { bookingDate, amountCents, counterpartyName, ...rest } = r;
    const { inserted } = await insertTransactions(db, [{ accountId: db === t.a.db ? accountId : accountB, bookingDate, amountCents, currency: 'EUR', counterpartyName: counterpartyName ?? null, descriptionRaw: 'x', merchantKey: 'name:x', displayName: 'x', source: 'camt', dedupeHash: `h${++n}`, needsReview: 0, createdAt: 't', ...rest }]);
    return inserted[0];
  };
  const categoryKeyOf = async (db: Phone['db'], id: number) =>
    (await db.select({ k: categories.key }).from(transactions).leftJoin(categories, eq(transactions.categoryId, categories.id)).where(eq(transactions.id, id)))[0].k;
  return { ...t, A: t.a.memberId!, B: t.b.memberId!, insertBankRow, categoryKeyOf };
}
const settle = (p: Phone, from: string, to: string, amountCents: number, day = '2026-10-01') => on(p, () => recordSettlement(p.db, { fromId: from, toId: to, amountCents, day }, NOW));
const match = async (p: Phone, at = '2026-10-04T08:00:00Z') => ({ linked: (await on(p, () => settleStep(p.db, new Date(at)))).linked });

test('Review Focus 3: the creditor records "settled", the bank credit two days later links once, the balance moves once', async () => {
  const { a, A, B, insertBankRow, categoryKeyOf } = await pairedWithRentOwing();
  expect(await owed(a, B)).toBe(60000);
  await settle(a, B, A, 60000);
  expect(await owed(a, B)).toBe(0);
  const tx = await insertBankRow(a.db, { bookingDate: '2026-10-03', amountCents: 60000, counterpartyName: 'S. Example' });
  expect(await match(a)).toEqual({ linked: 1 });
  expect((await listSettlements(a.db))[0].transactionId).toBe(tx);
  expect(await owed(a, B)).toBe(0);
  expect(await categoryKeyOf(a.db, tx)).toBeNull(); // C8 (P-2): the link keeps it out of every figure, so its category is left alone
  expect(await match(a, '2026-10-04T09:00:00Z')).toEqual({ linked: 0 });
});

test('Review Focus 6: the debtor cannot record; one settle record exists after both phones try', async () => {
  const { a, b, A, B } = await pairedWithRentOwing();
  await expect(settle(b, B, A, 60000)).rejects.toThrow();
  await settle(a, B, A, 60000);
  expect(await listSettlements(b.db)).toEqual([]);
  expect(await listSettlements(a.db)).toHaveLength(1);
  // the debtor's side of the balance: negative
  const fresh = await pairedWithRentOwing();
  expect(await owed(fresh.b, fresh.A)).toBe(-60000);
});

test('only an equal credit within 3 days is linked: another amount, a debit and a row 8 days away are not', async () => {
  const { a, A, B, insertBankRow } = await pairedWithRentOwing();
  await settle(a, B, A, 60000);
  await insertBankRow(a.db, { bookingDate: '2026-10-02', amountCents: 59999 });
  await insertBankRow(a.db, { bookingDate: '2026-10-02', amountCents: -60000 });
  await insertBankRow(a.db, { bookingDate: '2026-09-23', amountCents: 60000 });
  expect(await match(a)).toEqual({ linked: 0 });
  expect((await listSettlements(a.db))[0].transactionId).toBeNull();
});

test('a salary credit, a refund on a receipt, a commitment row and a purchase row are skipped', async () => {
  const { a, A, B, insertBankRow } = await pairedWithRentOwing();
  await settle(a, B, A, 60000);
  const x = a.db;
  const inc = (await x.insert(incomeSources).values({ label: 'Job', amountCents: 60000, cadence: 'monthly', dayOfMonth: 25, month: null, isPrimary: 0, confirmed: 1, active: 1 } as never).returning({ id: incomeSources.id }))[0].id;
  const rc = (await x.insert(receipts).values({ source: 'photo', merchant: 'Shop', purchasedAt: '2026-10-02', totalCents: 60000, status: 'confirmed', createdAt: 't' } as never).returning({ id: receipts.id }))[0].id;
  const cm = (await x.insert(commitments).values({ label: 'Refund line', amountCents: 60000, cadence: 'monthly', dueDay: 2, categoryId: 1, active: 1, confirmed: 1 } as never).returning({ id: commitments.id }))[0].id;
  await insertBankRow(x, { bookingDate: '2026-10-02', amountCents: 60000, incomeSourceId: inc });
  await insertBankRow(x, { bookingDate: '2026-10-02', amountCents: 60000, receiptId: rc });
  await insertBankRow(x, { bookingDate: '2026-10-02', amountCents: 60000, commitmentId: cm });
  const pt = await insertBankRow(x, { bookingDate: '2026-10-02', amountCents: 60000 });
  await x.insert(purchases).values({ source: 'manual', merchant: 'Shop', merchantKey: 'name:shop', purchasedAt: '2026-10-02', totalCents: 60000, status: 'matched', transactionId: pt, createdAt: 't' });
  expect(await match(a)).toEqual({ linked: 0 });
});

test('a credit categorised by hand keeps its category', async () => {
  const { a, A, B, insertBankRow, categoryKeyOf } = await pairedWithRentOwing();
  await settle(a, B, A, 60000);
  const boodschappen = (await a.db.select().from(categories).where(eq(categories.key, 'boodschappen')))[0].id;
  const tx = await insertBankRow(a.db, { bookingDate: '2026-10-02', amountCents: 60000, categoryId: boodschappen, categorySource: 'manual' });
  expect(await match(a)).toEqual({ linked: 1 });
  expect(await categoryKeyOf(a.db, tx)).toBe('boodschappen');
});

test('two identical settlements and two identical credits link one each', async () => {
  const { a, A, B, insertBankRow } = await pairedWithRentOwing();
  await settle(a, B, A, 5000, '2026-10-01');
  await on(a, () => recordSettlement(a.db, { fromId: B, toId: A, amountCents: 5000, day: '2026-10-01' }, new Date(NOW.getTime() + 11_000))); // not a double tap: 11 s later
  const t1 = await insertBankRow(a.db, { bookingDate: '2026-10-02', amountCents: 5000 });
  expect(await match(a)).toEqual({ linked: 1 });
  const t2 = await insertBankRow(a.db, { bookingDate: '2026-10-03', amountCents: 5000 });
  expect(await match(a)).toEqual({ linked: 1 });
  expect((await listSettlements(a.db)).map((s) => s.transactionId).sort()).toEqual([t1, t2].sort());
});

test('a settle where this phone is the debtor is never matched', async () => {
  const { a, b, A, B, insertBankRow } = await pairedWithRentOwing();
  await settle(a, B, A, 60000);
  await insertBankRow(b.db, { bookingDate: '2026-10-02', amountCents: 60000 });
  expect(await match(b)).toEqual({ linked: 0 });
});

test('a bank credit equal to what a member owes is proposed, not recorded', async () => {
  const { a, B, insertBankRow } = await pairedWithRentOwing();
  const tx = await insertBankRow(a.db, { bookingDate: '2026-10-03', amountCents: 60000 });
  const v = (await on(a, () => loadBalance(a.db, NOW)))!;
  expect(v.proposals).toEqual([{ memberId: B, amountCents: 60000, day: '2026-10-03', transactionId: tx }]);
  expect(await listSettlements(a.db)).toEqual([]);
});

// The pure core.
const members = [{ id: 'a', name: 'Sam', color: 'brand', removedAt: null, splitIncomeCents: null }, { id: 'b', name: 'Sara', color: 'vers', removedAt: null, splitIncomeCents: null }];
const split = (o: Record<string, unknown> = {}) => ({ id: 1, shareId: 's1', private: 0, kind: 'commitment', attachedId: null, label: 'Rent', amountCents: 100000, payerId: 'a', mode: 'equal', percentsJson: null, sharesJson: null, purchaseShareId: null, since: '2026-08-01', until: null, cadence: 'monthly', dueDay: 15, dueMonth: null, categoryKey: 'wonen', updatedAt: '2026-08-01T10:00:00.000Z', ...o }) as never;
const entriesOf = (splits: unknown[], today: string, extra: Record<string, unknown> = {}) => balanceEntries({ me: 'a', members, splits: splits as never[], today, ...extra });
const view = (splits: unknown[], today: string, extra: Record<string, unknown> = {}) =>
  buildBalance({ me: 'a', members, splits: splits as never[], settlements: [], today, cycle: { start: '2026-09-24', end: '2026-10-23' }, ...extra });

test('a shared commitment makes one entry per due occurrence from since and none before, none in the future', () => {
  expect(entriesOf([split()], '2026-10-04')).toHaveLength(2); // 15 Aug, 15 Sep; 15 Oct is not due yet
  expect(entriesOf([split()], '2026-10-15')).toHaveLength(2); // F4: an occurrence counts the day after it falls due
  expect(entriesOf([split()], '2026-10-16')).toHaveLength(3);
  expect(entriesOf([split({ since: '2026-09-16' })], '2026-10-04')).toHaveLength(0); // since after the 15th
  expect(view([split()], '2026-10-04').rows).toEqual([{ memberId: 'b', name: 'Sara', cents: 100000 }]);
});

test('every window honours its own dates and cadence, and a window ends the day the payer left', () => {
  const old = split({ id: 1, shareId: 's1', until: '2026-09-15', dueDay: 15 }); // 15 Aug counts, 15 Sep (until is exclusive) does not
  const next = split({ id: 2, shareId: 's2', since: '2026-09-15', amountCents: 80000, dueDay: 20 }); // 20 Sep counts
  const v = { entries: entriesOf([old, next], '2026-10-04') };
  expect(v.entries.map((e) => [e.shareId, e.amountCents])).toEqual([['s1', 100000], ['s2', 80000]]);
  const quarterly = split({ cadence: 'quarterly', dueMonth: 8, dueDay: 15 }); // Aug, Nov ...
  expect(entriesOf([quarterly], '2026-10-04')).toHaveLength(1);
  const gone = [members[0], { ...members[1], removedAt: '2026-09-01T00:00:00.000Z' }];
  expect(entriesOf([split({ payerId: 'b' })], '2026-10-04', { members: gone })).toHaveLength(1); // 15 Aug counts, 15 Sep is after the payer left
});

test('a purchase split is one entry from its frozen shares; yourShare and the period total count the period only', () => {
  const lidl = split({ kind: 'purchase', id: 3, shareId: 's3', label: 'Lidl', amountCents: 1001, payerId: 'b', sharesJson: JSON.stringify({ a: 500, b: 501 }), since: '2026-10-02', cadence: null, dueDay: null, categoryKey: null });
  const v = view([lidl, split()], '2026-10-04');
  expect(v.entries.find((e) => e.kind === 'purchase')).toMatchObject({ payerId: 'b', amountCents: 1001, day: '2026-10-02' });
  expect(v.periodTotalCents).toBe(1001); // 15 Sep is before the period (24 Sep), 15 Oct is not due
  expect(v.yourShareCents).toBe(500);
  expect(v.rows).toEqual([{ memberId: 'b', name: 'Sara', cents: 100000 - 500 }]); // b owes a two rent shares of 500,00, a owes b 5,00
  expect(view([split({ kind: 'purchase', sharesJson: 'not json', since: '2026-10-02' })], '2026-10-04').entries).toEqual([]);
});

test('three members net into pairs and never claim a bilateral debt', () => {
  const m3 = [...members, { id: 'c', name: 'Cas', color: 'sparen', removedAt: null, splitIncomeCents: null }];
  const v = view([split({ since: '2026-09-01', dueDay: 1 })], '2026-10-04', { members: m3 });
  expect(v.rows.map((r) => r.memberId).sort()).toEqual(['b', 'c']);
  expect(v.rows.every((r) => r.cents > 0)).toBe(true);
  expect(v.netted).toBe(true);
});

describe('COR1: a leaver or a late joiner moves no past entry and no balance', () => {
  const m3 = (o: Record<string, unknown> = {}) => [
    { ...members[0], joinedAt: '2026-01-01T09:00:00.000Z' }, { ...members[1], joinedAt: '2026-01-01T09:00:00.000Z', ...o },
    { id: 'c', name: 'Cas', color: 'sparen', removedAt: null, splitIncomeCents: null, joinedAt: '2026-01-01T09:00:00.000Z' },
  ];
  test('b leaves after paying their two thirds-of-rent shares: the old entries stay three-way and the settle still squares them', () => {
    const settle = { fromId: 'b', toId: 'a', amountCents: 66666, day: '2026-09-20' };
    const before = buildBalance({ me: 'a', members: m3(), splits: [split()], settlements: [settle], today: '2026-10-04' });
    const after = buildBalance({ me: 'a', members: m3({ removedAt: '2026-10-01T09:00:00.000Z' }), splits: [split()], settlements: [settle], today: '2026-10-20' });
    expect(entriesOf([split()], '2026-10-20', { members: m3({ removedAt: '2026-10-01T09:00:00.000Z' }) }).slice(0, 2).map((e) => e.shares)).toEqual([{ a: 33334, b: 33333, c: 33333 }, { a: 33334, b: 33333, c: 33333 }]);
    expect(before.rows.find((r) => r.memberId === 'b')?.cents).toBe(0); // squared
    expect(after.rows.find((r) => r.memberId === 'b')).toBeUndefined(); // still squared, not "a owes b"
    expect(after.rows.find((r) => r.memberId === 'c')?.cents).toBe(33333 + 33333 + 50000); // 15 Oct is two-way: b had left
  });
  test('a member who joined on 2026-09-01 owes nothing for 15 Aug', () => {
    const e = entriesOf([split()], '2026-10-04', { members: m3({ joinedAt: '2026-09-01T09:00:00.000Z' }) });
    expect(e.map((x) => Object.keys(x.shares).sort())).toEqual([['a', 'c'], ['a', 'b', 'c']]);
  });
});

describe('SEC3/F1: a crafted since cannot make the balance spin', () => {
  test('a split from year 1 reads as fast as one from ten years back (the loop is capped at 120 months)', () => {
    const t0 = Date.now();
    const e = entriesOf([split({ since: '0001-01-01' })], '2026-10-04');
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(e.length).toBeLessThanOrEqual(121);
  });
});

describe('F3: the view carries the period purchases only', () => {
  test('a commitment never enters view.entries, a purchase outside the period does not either, sinceDay still counts everything', () => {
    const old = split({ kind: 'purchase', id: 3, shareId: 's3', label: 'Old', amountCents: 100, sharesJson: JSON.stringify({ a: 50, b: 50 }), since: '2026-05-02', cadence: null, dueDay: null, categoryKey: null });
    const now = split({ kind: 'purchase', id: 4, shareId: 's4', label: 'Now', amountCents: 100, sharesJson: JSON.stringify({ a: 50, b: 50 }), since: '2026-10-02', cadence: null, dueDay: null, categoryKey: null });
    const v = view([split(), old, now], '2026-10-04');
    expect(v.entries.map((e) => e.shareId)).toEqual(['s4']);
    expect(v.sinceDay).toBe('2026-05-02');
    expect(v.purchaseCount).toBe(2);
  });
});

// Clarity C6: a yearly split sets its reserve aside every period; the balance still holds only what fell due.
test('a yearly split enters the balance on its due date only, not in the months between', () => {
  const tax = (o: Record<string, unknown> = {}) => split({ id: 2, shareId: 's2', label: 'Tax', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 9, ...o });
  expect(entriesOf([split(), tax()], '2026-12-04').map((e) => [e.label, e.day])).toEqual([['Rent', '2026-08-15'], ['Tax', '2026-09-12'], ['Rent', '2026-09-15'], ['Rent', '2026-10-15'], ['Rent', '2026-11-15']]);
  expect(view([split(), tax()], '2026-12-04').balanceCents).toBe(4 * 50000 + 12000);
  const rentOnly = view([split()], '2026-12-04');
  const notDue = view([split(), tax({ dueMonth: 3 })], '2026-12-04');
  expect({ ...notDue, fixed: rentOnly.fixed }).toEqual(rentOnly);
});

describe('COR8: a credit is offered to one row only', () => {
  test('two members owing the same amount are not both offered the one credit', () => {
    const rows = [{ memberId: 'b', name: 'B', cents: 5000 }, { memberId: 'c', name: 'C', cents: 5000 }];
    const credits = [{ id: 9, bookingDate: '2026-10-03', amountCents: 5000, name: null, payers: [] as string[] }, { id: 10, bookingDate: '2026-10-02', amountCents: 5000, name: null, payers: [] as string[] }];
    expect(proposeCredits(rows, credits).map((p) => [p.memberId, p.transactionId])).toEqual([['b', 9], ['c', 10]]);
    expect(proposeCredits(rows, credits.slice(0, 1)).map((p) => [p.memberId, p.transactionId])).toEqual([['b', 9]]);
  });
  test('an account that is known goes to its own member, whatever the order; to another one only when that member has none, for exactly what they owe', () => {
    const rows = [{ memberId: 'b', name: 'B', cents: 5000 }, { memberId: 'c', name: 'C', cents: 5000 }];
    const credit = (id: number, amountCents: number, payers: string[]) => ({ id, bookingDate: '2026-10-03', amountCents, name: null, payers });
    const offered = (known: string[], ...credits: ReturnType<typeof credit>[]) => proposeCredits(rows, credits, new Set(known)).map((p) => [p.memberId, p.transactionId, p.amountCents]);
    expect(offered(['c'], credit(1, 5000, ['c']), credit(2, 5000, []))).toEqual([['b', 2, 5000], ['c', 1, 5000]]);
    expect(offered(['b', 'c'], credit(1, 5000, ['c']))).toEqual([['c', 1, 5000]]);
    expect(offered(['c'], credit(1, 5000, ['c']))).toEqual([['b', 1, 5000], ['c', 1, 5000]]); // two can pay from one account (E-5)
    expect(offered(['c'], credit(1, 4000, ['c']))).toEqual([['c', 1, 4000]]);
    expect(offered(['b'], credit(1, 4000, ['b']), credit(2, 5000, []))).toEqual([['b', 2, 5000]]); // exactly what is owed first
    expect(offered(['b'], credit(1, 4000, ['b']), credit(2, 4000, []))).toEqual([['b', 1, 4000]]); // another amount only from a known account
  });
});

describe('whose payment it can be, and what the balance becomes (the cards on Plan → Shared)', () => {
  const rows = [{ memberId: 'b', name: 'B', cents: 5000 }, { memberId: 'c', name: 'C', cents: 5000 }];
  const credit = (o: Partial<SettleCredit> = {}): SettleCredit => ({ id: 1, bookingDate: '2026-10-03', amountCents: 5000, name: 'S. Example', payers: [], personal: true, ...o });
  const asks = (credits: SettleCredit[], known: string[] = [], owed = rows) => proposeCredits(owed, credits, new Set(known)).map((p) => [p.memberId, p.or ?? null, !!p.keeps]);
  test('two who owe exactly that and whose account nobody knows: either; one whose own account is known is not guessed', () => {
    expect(asks([credit()])).toEqual([['b', 'c', false]]);
    expect(asks([credit()], ['c'])).toEqual([['b', null, true]]);
    expect(asks([credit({ payers: ['c'] })], ['c'])).toEqual([['b', 'c', false], ['c', 'b', false]]); // two can pay from one account
    expect(asks([credit({ payers: ['c'] })], ['b', 'c'])).toEqual([['c', null, false]]);
  });
  test('"next time by itself" only for an account of one person that is new, for exactly what is owed', () => {
    const one = rows.slice(0, 1);
    expect(asks([credit()], [], one)).toEqual([['b', null, true]]);
    expect(asks([credit({ personal: undefined })], [], one)).toEqual([['b', null, false]]); // a payment request, a firm
    expect(asks([credit({ payers: ['b'] })], ['b'], one)).toEqual([['b', null, false]]); // known already
    expect(asks([credit({ ofIncome: true })], [], one)).toEqual([['b', null, false]]); // asked every time while it is in the plan as income
  });
  test('rowsAfter: a payment moves the pair, and with three members the netting is worked out again', () => {
    const members = ['me', 'b', 'c'].map((id) => ({ id, name: id, color: 'vers', removedAt: null, splitIncomeCents: null }));
    const after = (nets: Record<string, number>, id: string, cents: number) => rowsAfter({ me: 'me', members, nets }, id, cents).map((r) => [r.memberId, r.cents]);
    expect(after({ me: 8640, b: -8640, c: 0 }, 'b', 10000)).toEqual([['b', -1360], ['c', 0]]);
    expect(after({ me: 3000, b: -8640, c: 5640 }, 'b', 3000)).toEqual([['b', 0], ['c', 0]]); // what is left of hers is between the two of them
    expect(after({ me: 8640, b: -8640, c: 0 }, 'b', -4500)).toEqual([['b', 13140], ['c', 0]]); // taken back
  });
});

test('C8: a settle-up of any age still finds the credit that was booked in its days (a statement read later, or again after a reset)', async () => {
  const { a, A, B, insertBankRow } = await pairedWithRentOwing();
  await settle(a, B, A, 60000);
  await insertBankRow(a.db, { bookingDate: '2026-10-05', amountCents: 60000 }); // four days after: not this one
  expect(await match(a, '2026-12-31T08:00:00Z')).toEqual({ linked: 0 });
  const tx = await insertBankRow(a.db, { bookingDate: '2026-10-03', amountCents: 60000 });
  expect(await match(a, '2026-12-31T08:00:00Z')).toEqual({ linked: 1 });
  expect((await listSettlements(a.db))[0].transactionId).toBe(tx);
});

test('COR7: the matcher leaves the category of a credit a rule or the AI filed', async () => {
  const { a, A, B, insertBankRow, categoryKeyOf } = await pairedWithRentOwing();
  await settle(a, B, A, 60000);
  const wonen = (await a.db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'wonen')))[0].id;
  const tx = await insertBankRow(a.db, { bookingDate: '2026-10-03', amountCents: 60000, categoryId: wonen, categorySource: 'rule' });
  expect(await match(a)).toEqual({ linked: 1 });
  expect(await categoryKeyOf(a.db, tx)).toBe('wonen');
});

// C8 replaces ruling 15 of S2 (docs/DECISIONS.md): of a shared purchase that I paid only my part is spending. What stays: a settle-up I receive is neither income nor spending.
test('an own-paid shared purchase counts at my part, a received settle-up credit is neither income nor spend', async () => {
  const { a, A, B, insertBankRow } = await pairedWithRentOwing();
  const CYCLE = { start: '2026-09-24', end: '2026-10-23', days: 30, elapsed: 10, left: 20, nextPayday: '2026-10-24' };
  const groceries = (await a.db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'boodschappen')))[0].id;
  const spend = async () => { const i = await loadCycleInputs(a.db, CYCLE as never) as never as { variableSpentCents: number; receivedIncomeCents: number }; return { spent: i.variableSpentCents, income: i.receivedIncomeCents }; };
  const before = await spend();
  const debit = await insertBankRow(a.db, { bookingDate: '2026-10-02', amountCents: -2000, categoryId: groceries, categorySource: 'rule' });
  const purchaseId = await on(a, () => ensurePurchaseForTransaction(a.db, debit, NOW));
  await on(a, () => setSplit(a.db, { kind: 'purchase', attachedId: purchaseId, label: 'AH', amountCents: 2000, payerId: A, mode: 'equal', shares: { [A]: 1000, [B]: 1000 }, purchaseShareId: 'f'.repeat(32), since: '2026-10-02' }, NOW));
  const afterSplit = await spend();
  expect(afterSplit.spent - before.spent).toBe(1000); // my half, not the whole payment
  await settle(a, B, A, 60000);
  await insertBankRow(a.db, { bookingDate: '2026-10-03', amountCents: 60000 });
  expect(await match(a)).toEqual({ linked: 1 });
  expect(await spend()).toEqual(afterSplit); // the credit moved nothing: not income, not a refund of spending
});

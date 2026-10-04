import { eq } from 'drizzle-orm';
import { seedTaxonomy } from '@/data/seed';
import { categories, commitments, incomeSources, purchases, receipts, transactions } from '@/data/schema';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { listSettlements, recordSettlement, setSplit } from '@/data/repos/split';
import { NOW, on, pair2, syncBoth, type Phone } from '../testHelpers';
import { buildBalance, loadBalance, matchSettlements } from '../settle';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

const rent = (p: Phone, over = {}) => ({ kind: 'commitment' as const, attachedId: 7, label: 'Rent', amountCents: 120000, payerId: p.memberId!, mode: 'equal' as const, since: '2026-10-01', cadence: 'monthly' as const, dueDay: 1, dueMonth: null, categoryKey: 'wonen', ...over });
const balanceRows = async (p: Phone, now = NOW) => (await on(p, () => loadBalance(p.db, now)))!.rows;
const owed = async (p: Phone, id: string) => (await balanceRows(p)).find((r) => r.memberId === id)!.cents;

async function pairedWithRentOwing() {
  const t = await pair2([]);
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
const match = (p: Phone, at = '2026-10-04T08:00:00Z') => on(p, () => matchSettlements(p.db, new Date(at)));

test('Review Focus 3: the creditor records "settled", the bank credit two days later links once, the balance moves once', async () => {
  const { a, A, B, insertBankRow, categoryKeyOf } = await pairedWithRentOwing();
  expect(await owed(a, B)).toBe(60000);
  await settle(a, B, A, 60000);
  expect(await owed(a, B)).toBe(0);
  const tx = await insertBankRow(a.db, { bookingDate: '2026-10-03', amountCents: 60000, counterpartyName: 'S. Example' });
  expect(await match(a)).toEqual({ linked: 1 });
  expect((await listSettlements(a.db))[0].transactionId).toBe(tx);
  expect(await owed(a, B)).toBe(0);
  expect(await categoryKeyOf(a.db, tx)).toBe('overboeking');
  expect(await match(a, '2026-10-04T09:00:00Z')).toEqual({ linked: 0 });
});

test('Review Focus 6: the debtor cannot record; one settle record exists after both phones try', async () => {
  const { a, b, A, B } = await pairedWithRentOwing();
  await expect(settle(b, B, A, 60000)).rejects.toThrow();
  await settle(a, B, A, 60000);
  expect(await listSettlements(b.db)).toEqual([]);
  expect(await listSettlements(a.db)).toHaveLength(1);
  // the debtor's side of the balance: negative, and no settle capability in the model
  const fresh = await pairedWithRentOwing();
  expect(await owed(fresh.b, fresh.A)).toBe(-60000);
  expect((await on(fresh.b, () => loadBalance(fresh.b.db, NOW)))!.canSettle).toBe(false);
  expect((await on(fresh.a, () => loadBalance(fresh.a.db, NOW)))!.canSettle).toBe(true);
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
  await settle(a, B, A, 5000, '2026-10-01');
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
const view = (splits: unknown[], today: string, extra: Record<string, unknown> = {}) =>
  buildBalance({ me: 'a', members, splits: splits as never[], settlements: [], today, cycle: { start: '2026-09-24', end: '2026-10-23' }, ...extra });

test('a shared commitment makes one entry per due occurrence from since and none before, none in the future', () => {
  expect(view([split()], '2026-10-04').entries).toHaveLength(2); // 15 Aug, 15 Sep; 15 Oct is not due yet
  expect(view([split()], '2026-10-15').entries).toHaveLength(3);
  expect(view([split({ since: '2026-09-16' })], '2026-10-04').entries).toHaveLength(0); // since after the 15th
  expect(view([split()], '2026-10-04').rows).toEqual([{ memberId: 'b', name: 'Sara', cents: 100000 }]);
});

test('every window honours its own dates and cadence, and a window ends the day the payer left', () => {
  const old = split({ id: 1, shareId: 's1', until: '2026-09-15', dueDay: 15 }); // 15 Aug counts, 15 Sep (until is exclusive) does not
  const next = split({ id: 2, shareId: 's2', since: '2026-09-15', amountCents: 80000, dueDay: 20 }); // 20 Sep counts
  const v = view([old, next], '2026-10-04');
  expect(v.entries.map((e) => [e.shareId, e.amountCents])).toEqual([['s1', 100000], ['s2', 80000]]);
  const quarterly = split({ cadence: 'quarterly', dueMonth: 8, dueDay: 15 }); // Aug, Nov ...
  expect(view([quarterly], '2026-10-04').entries).toHaveLength(1);
  const gone = [members[0], { ...members[1], removedAt: '2026-09-01T00:00:00.000Z' }];
  expect(view([split({ payerId: 'b' })], '2026-10-04', { members: gone }).entries).toHaveLength(1); // 15 Aug counts, 15 Sep is after the payer left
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

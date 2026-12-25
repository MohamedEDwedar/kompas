import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import initSqlJs, { type SqlValue } from 'sql.js';
import { cycleFor } from '@/engine/cycle';
import type { ResolvedPeriod } from '@/engine/period';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { addMember, createHouseholdRow } from '@/sharing/repo';
import type { Db } from '../db';
import migrations from '../migrations/migrations';
import { listBudgetsWithSpend } from '../repos/budgets';
import { categoryActualsMany, categorySpendMany, loadCycleInputsMany } from '../repos/cycleBatch';
import { loadCycleInputs } from '../repos/engineInputs';
import { upsertAccount } from '../repos/import';
import { loadJoint } from '../repos/jointPot';
import { jointAmong } from '../repos/jointRows';
import { loadInstalmentFacts } from '../repos/liabilities';
import { categoryAndUnbanked, categoryOutMany, categoryTotals, explainFigures, moneyTotals } from '../repos/money';
import { shareDeltas } from '../repos/myShare';
import { getPurchaseByTransaction } from '../repos/purchases';
import { listSettleCredits, paidPairs, paymentsInPlan, receivedPairs, settledOnJoint } from '../repos/settleRows';
import { endCostsOfJoint, endExpiredSplits, followEndedCosts, jointBills } from '../repos/sharedCosts';
import { endPaymentsOfCosts, jointPayments } from '../repos/split';
import { dailySpend } from '../repos/today';
import { listTransactionsLite } from '../repos/transactions';
import { schema } from '../schema';
import { seedTaxonomy } from '../seed';
import { makeTestDb } from './testDb';

// The tests run on the SQLite of better-sqlite3, which is newer than the one of the phone (expo-sqlite) and that of the web build (sql.js, the oldest of the
// three). A statement that only the new one takes is refused as a whole there, and every page that reads it stays empty, also for somebody who shares nothing.
// So the long statements of your share (Clarity C8) are read here on the oldest engine too, over the same rows, and must give the same.
const s = schema;

async function webDb(): Promise<Db> {
  const SQL = await initSqlJs({ locateFile: () => require.resolve('sql.js/dist/sql-wasm.wasm') });
  const raw = new SQL.Database();
  const bundle = migrations.migrations as Record<string, string>;
  for (const entry of migrations.journal.entries) for (const stmt of bundle[`m${String(entry.idx).padStart(4, '0')}`].split('--> statement-breakpoint')) if (stmt.trim()) raw.run(stmt);
  return drizzle(async (query, params, method) => {
    if (method === 'run') { raw.run(query, params as SqlValue[]); return { rows: [] }; }
    const stmt = raw.prepare(query);
    try {
      stmt.bind(params as SqlValue[]);
      const rows: SqlValue[][] = [];
      while (stmt.step()) rows.push(stmt.get());
      return { rows: (method === 'get' ? rows[0] : rows) as SqlValue[][] };
    } finally { stmt.free(); }
  }, { schema }) as unknown as Db;
}

/** One of everything: a shared purchase with money back, one of hers, an order paid later, the rent, a settle-up on each side, and her account. */
async function fill(db: Db): Promise<void> {
  await seedTaxonomy(db);
  const cats = new Map((await db.select().from(s.categories)).map((c) => [c.key, c.id])), cat = (k: string) => cats.get(k)!;
  await createHouseholdRow(db, { name: 'Home', myMemberId: 'me', now: new Date('2026-09-01T10:00:00Z') });
  for (const [id, name] of [['me', 'Sam'], ['sa', 'Sara']]) await addMember(db, { id, name, color: 'brand', publicKey: 'AAAA', joinedAt: '2026-09-01T10:00:00.000Z' });
  await upsertAccount(db, { iban: 'NL00TEST0000000001', provider: 'camt', currency: 'EUR' });
  await db.insert(s.commitments).values({ label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 1, categoryId: cat(CATEGORY_KEY.housing), confirmed: 1, active: 1 });
  await db.insert(s.incomeSources).values({ label: 'Sara', amountCents: 5000, cadence: 'monthly', dayOfMonth: 12, isPrimary: 0, confirmed: 1, active: 1, merchantKey: 'iban:NL00TEST0000000011' });
  const tx = (id: number, day: string, cents: number, category: string, o: Partial<typeof s.transactions.$inferInsert> = {}) => db.insert(s.transactions).values({
    id, accountId: 1, bookingDate: day, amountCents: cents, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:SHOP', displayName: 'Shop', source: 'camt', dedupeHash: `t${id}`, needsReview: 0, createdAt: 't', categoryId: cat(category), ...o,
  });
  const SARA = { merchantKey: 'iban:NL00TEST0000000011', counterpartyIban: 'NL00TEST0000000011', counterpartyName: 'S. Example' };
  await tx(1, '2026-10-02', -10000, CATEGORY_KEY.groceries);
  await tx(2, '2026-10-14', 4000, CATEGORY_KEY.refund);
  await tx(3, '2026-10-12', 5000, CATEGORY_KEY.other, SARA);
  await tx(4, '2026-10-05', -30900, CATEGORY_KEY.clothing, { source: 'manual' });
  await tx(5, '2026-10-01', -99000, CATEGORY_KEY.housing, { commitmentId: 1 });
  await tx(6, '2026-10-20', 2500, CATEGORY_KEY.income, { ...SARA, incomeSourceId: 1 });
  await tx(7, '2026-10-21', -700, CATEGORY_KEY.other, SARA);
  await db.insert(s.liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 30900, currentBalanceCents: 20600, balanceSource: 'derived', updatedAt: 't' });
  await db.insert(s.liabilityPurchases).values({ liabilityId: 1, merchant: 'Shop', amountCents: 30900, plan: 'in_3', firstDue: '2026-10-05', instalments: 3, remainingCents: 20600, source: 'manual', transactionId: 4, createdAt: 't' });
  const buy = (transactionId: number, cents: number) => db.insert(s.purchases).values({ source: 'manual', merchant: 'Shop', merchantKey: 'name:SHOP', purchasedAt: '2026-10-02', totalCents: cents, status: 'matched', transactionId, dedupeHash: `split-tx:${transactionId}`, createdAt: 't' });
  await buy(1, 10000); await buy(4, 30900);
  const split = (o: Omit<typeof s.shareSplits.$inferInsert, 'label' | 'mode' | 'updatedAt'>) => db.insert(s.shareSplits).values({ label: 'x', mode: 'equal', updatedAt: '2026-10-02T10:00:00.000Z', ...o });
  const parts = (me: number, sa: number) => JSON.stringify({ me, sa });
  await split({ shareId: 'a', kind: 'purchase', attachedId: 1, amountCents: 10000, payerId: 'me', sharesJson: parts(5000, 5000), purchaseShareId: 'pa', since: '2026-10-02', categoryKey: CATEGORY_KEY.groceries });
  await split({ shareId: 'b', kind: 'correction', attachedId: 1, amountCents: -4000, payerId: 'me', sharesJson: parts(-2000, -2000), purchaseShareId: 'pa', since: '2026-10-13', categoryKey: CATEGORY_KEY.groceries });
  await split({ shareId: 'c', kind: 'purchase', attachedId: 2, amountCents: 30900, payerId: 'me', sharesJson: parts(15450, 15450), purchaseShareId: 'pc', since: '2026-10-05', categoryKey: CATEGORY_KEY.clothing });
  await split({ shareId: 'd', kind: 'purchase', amountCents: 6000, payerId: 'sa', sharesJson: parts(3000, 3000), purchaseShareId: 'pd', since: '2026-10-08', categoryKey: CATEGORY_KEY.groceries });
  await split({ shareId: 'e', kind: 'correction', amountCents: 0, payerId: 'sa', sharesJson: parts(1000, -1000), purchaseShareId: 'pd', since: '2026-10-09', categoryKey: CATEGORY_KEY.groceries });
  await split({ shareId: 'f', kind: 'commitment', attachedId: 1, amountCents: 99000, payerId: 'me', since: '2026-09-24', cadence: 'monthly', dueDay: 1, categoryKey: CATEGORY_KEY.housing });
  await db.insert(s.shareSettlements).values([
    { shareId: 'g', fromId: 'sa', toId: 'me', amountCents: 5000, day: '2026-10-12', transactionId: 3, createdAt: 't' },
    { shareId: 'h', fromId: 'sa', toId: 'me', amountCents: 2500, day: '2026-10-20', transactionId: null, createdAt: 't' },
    { shareId: 'i', fromId: 'me', toId: 'sa', amountCents: 700, day: '2026-10-21', transactionId: null, createdAt: 't' },
  ]);
  await db.insert(s.settings).values({ key: 'share.settle.payer.sa', value: JSON.stringify([{ iban: 'NL00TEST0000000011', name: 'S. Example', by: ['g'] }]), updatedAt: 't' });
  await db.insert(s.wishlist).values({ label: 'Lamp', amountCents: 8000, createdAt: 't', decideAfter: '2026-10-01', status: 'bought', decidedAt: '2026-10-10T10:00:00.000Z' });
  for (const k of [CATEGORY_KEY.groceries, CATEGORY_KEY.clothing]) await db.insert(s.budgets).values({ categoryId: cat(k), limitCents: 50000, createdAt: 't' });
}

/** The account the two have together, marked on the 10th: before that a payment from it was shared, money put on it was taken for a settle-up, and it paid the energy, which is shared. */
async function fillJoint(db: Db): Promise<void> {
  const cat = new Map((await db.select().from(s.categories)).map((c) => [c.key, c.id]));
  await db.insert(s.accounts).values({ id: 2, iban: 'NL00TEST0000000777', provider: 'camt', name: 'Joint', role: 'current', inBudget: 0, jointSince: '2026-10-10', createdAt: 't' });
  await db.insert(s.commitments).values({ id: 2, label: 'Energy', amountCents: 16000, cadence: 'monthly', dueDay: 5, categoryId: cat.get(CATEGORY_KEY.housing)!, confirmed: 1, active: 1 });
  const tx = (id: number, day: string, cents: number, o: Partial<typeof s.transactions.$inferInsert> = {}) => db.insert(s.transactions).values({
    id, accountId: 2, bookingDate: day, amountCents: cents, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:SHOP', displayName: 'Shop', source: 'camt', dedupeHash: `t${id}`, needsReview: 0, createdAt: 't', categoryId: cat.get(CATEGORY_KEY.groceries), ...o,
  });
  await tx(20, '2026-10-06', -8000);
  await tx(21, '2026-10-07', 7000, { merchantKey: 'iban:NL00TEST0000000011', counterpartyIban: 'NL00TEST0000000011', counterpartyName: 'S. Example' });
  await tx(22, '2026-10-05', -16000, { commitmentId: 2, categoryId: cat.get(CATEGORY_KEY.housing) });
  await db.insert(s.purchases).values({ id: 3, source: 'manual', merchant: 'Shop', merchantKey: 'name:SHOP', purchasedAt: '2026-10-06', totalCents: 8000, status: 'matched', transactionId: 20, dedupeHash: 'split-tx:20', createdAt: 't' });
  const split = { label: 'x', mode: 'equal' as const, updatedAt: '2026-10-06T10:00:00.000Z', payerId: 'me' };
  await db.insert(s.shareSplits).values({ ...split, shareId: 'j', kind: 'purchase', attachedId: 3, amountCents: 8000, sharesJson: JSON.stringify({ me: 4000, sa: 4000 }), purchaseShareId: 'pj', since: '2026-10-06', categoryKey: CATEGORY_KEY.groceries });
  await db.insert(s.shareSplits).values({ ...split, shareId: 'l', kind: 'commitment', attachedId: 2, amountCents: 16000, since: '2026-09-24', cadence: 'monthly', dueDay: 5, categoryKey: CATEGORY_KEY.housing });
  await db.insert(s.shareSettlements).values({ shareId: 'k', fromId: 'sa', toId: 'me', amountCents: 7000, day: '2026-10-07', transactionId: 21, createdAt: 't' });
}

const NOW = new Date('2026-10-22T10:00:00Z');
const OCT = cycleFor(24, new Date('2026-10-04T10:00:00Z')), NOV = cycleFor(24, new Date('2026-11-04T10:00:00Z'));
const W = { start: OCT.start, end: OCT.end, days: 30 }, P = { window: W, compare: { start: '2026-08-24', end: '2026-09-23', days: 31 } } as ResolvedPeriod;
const READS: Record<string, (db: Db) => Promise<unknown>> = {
  corrections: (db) => shareDeltas(db, OCT.start, OCT.end),
  'one period': (db) => loadCycleInputs(db, OCT), 'many periods': (db) => loadCycleInputsMany(db, [OCT, NOV]), instalments: loadInstalmentFacts,
  budgets: (db) => listBudgetsWithSpend(db, OCT.start, OCT.end, null), 'budgets of many periods': (db) => categoryActualsMany(db, [OCT, NOV]), 'the series of a category': (db) => categorySpendMany(db, [OCT, NOV], CATEGORY_KEY.groceries), 'the day bars': (db) => dailySpend(db, OCT.start, OCT.end),
  'Money, all': (db) => moneyTotals(db, P), 'Money, mine': (db) => moneyTotals(db, P, 'mine'), 'Money, shared': (db) => moneyTotals(db, P, 'shared'), 'By category': (db) => categoryTotals(db, P), 'the sheet of Out': (db) => explainFigures(db, P),
  'a row of Money over the periods': (db) => categoryOutMany(db, [OCT, NOV], CATEGORY_KEY.groceries), 'a row of Money and its budget': (db) => categoryAndUnbanked(db, OCT, CATEGORY_KEY.clothing),
  'credits to settle with': (db) => listSettleCredits(db, OCT.start, OCT.end), 'credits of a settle-up': (db) => receivedPairs(db, 'me', 3), 'debits of a settle-up': (db) => paidPairs(db, 'me'),
  'payments between members in the plan': paymentsInPlan, 'what detection reads': listTransactionsLite, 'the purchase of a payment': (db) => getPurchaseByTransaction(db, 1),
  'payments whose cost is shared': (db) => endPaymentsOfCosts(db, NOW), 'shared costs past their last day': (db) => endExpiredSplits(db, NOW), 'the questions about them': (db) => followEndedCosts(db, NOW),
};

const JOINT_READS: Record<string, (db: Db) => Promise<unknown>> = {
  'the pot': async (db) => (await loadJoint(db, NOW))?.pot.puts.map((p) => p.inCents) ?? null,
  'shared payments from a joint account': jointPayments, 'bills it paid': (db) => jointBills(db, NOW), 'settle-ups on it': (db) => settledOnJoint(db, 'me'),
  'which are its': async (db) => { const of = await jointAmong(db, { transactions: [1, 4, 20, 22], commitments: [1, 2] }); return [[...of.transactions], [...of.commitments]]; }, 'shared costs it pays': (db) => endCostsOfJoint(db, NOW),
};
const CORRECTIONS = [['2026-10-02', -5000], ['2026-10-14', 2000], ['2026-10-05', -15450], ['2026-10-08', 3000], ['2026-10-09', 1000], ['2026-10-12', 5000]];

test.each([null, '2026-10-20'])('the same with a joint account, whose rows are never corrected, also when it is joint no more (%s)', async (jointUntil) => {
  const web = await webDb(), here = makeTestDb().db;
  for (const db of [web, here]) { await fill(db); await fillJoint(db); await db.update(s.accounts).set({ jointUntil }).where(eq(s.accounts.id, 2)); }
  const got: unknown[] = [];
  for (const [name, read] of Object.entries({ ...JOINT_READS, ...READS })) {
    const value = await read(here);
    expect([name, await read(web)]).toEqual([name, value]);
    if (name in JOINT_READS) got.push(value);
  }
  // A cost is asked for what comes: with the account the owner's alone again it is theirs, and its sharing is not ended.
  expect(got).toEqual([jointUntil ? null : [0, 7000], [{ purchaseId: 3, late: false }], [{ costId: 2, due: '2026-10-05' }], ['k'], [[20, 22], jointUntil ? [] : [2]], jointUntil ? { ended: 0, said: 0 } : { ended: 1, said: 1 }]);
  expect((await shareDeltas(web, OCT.start, OCT.end)).map((d) => [d.day, d.cents])).toEqual(CORRECTIONS);
});

test('every statement of your share runs on the oldest SQLite the app meets, and gives the same there', async () => {
  const web = await webDb(), here = makeTestDb().db;
  for (const db of [web, here]) await fill(db);
  for (const [name, read] of Object.entries(READS)) {
    const value = await read(here);
    expect([name, await read(web)]).toEqual([name, value]);
  }
  expect((await shareDeltas(web, OCT.start, OCT.end)).map((d) => [d.day, d.cents])).toEqual(CORRECTIONS);
});

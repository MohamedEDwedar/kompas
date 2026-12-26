import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { demoNow } from '@/data/demo/states';
import { getHealthSeries } from '@/data/repos/analytics';
import { currentCycle, loadCycleInputs } from '@/data/repos/engineInputs';
import { upsertAccount } from '@/data/repos/import';
import { addLiability, addLiabilityPurchase, listLiabilities } from '@/data/repos/liabilities';
import { loadDue } from '@/data/repos/payments';
import { setSetting } from '@/data/repos/settings';
import { accounts, budgets, categories, commitments, cycles, goals, incomeSources, receipts, shareHousehold, shareMembers, shareSplits, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { cycleQuantities } from '@/engine/budget';
import type { CycleSummary } from '@/engine/cycleClose';
import { visibleParts, type ExplainLine, type ExplainModel } from '@/engine/explain';
import { THIS_PERIOD } from '@/engine/period';
import { refundPayLater } from '@/integrations/liabilities/bnplCommon';
import { t, tr } from '@/i18n';
import { formatCents } from '@/lib/money';
import { buildDue } from '../useDue';
import { EXPLAIN_BUILDERS, leftModel, type BuiltExplainKind } from '../useExplain';
import { buildLiabilities } from '../useLiabilities';
import { loadToday } from '../useToday';
import { QUERY_READS } from '../queryKeys';

// Clarity C6: the explanations of Left to spend, Due, Outstanding and Health. Every sheet adds up to the figure it explains, to the cent,
// from the same source as the screen that opens it.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

const NOW = new Date('2026-09-13T12:00:00+02:00'); // the period 24 Aug – 23 Sep
const build = async (kind: BuiltExplainKind, o: { demo?: boolean; lang?: 'en' | 'nl' | 'ar'; now?: Date } = {}) =>
  (await EXPLAIN_BUILDERS[kind]({ sel: THIS_PERIOD, now: o.now ?? NOW, lang: o.lang ?? 'en', demo: o.demo ?? false, props: {} })) as ExplainModel;
const line = (m: ExplainModel, id: string) => m.lines.find((l) => l.id === id) as ExplainLine;
const sum = (xs: { cents: number }[] | undefined) => (xs ?? []).reduce((a, x) => a + x.cents, 0);
const named = (xs: { label: string; cents: number }[] | undefined) => (xs ?? []).map((x) => [x.label, x.cents]);
const links = (m: ExplainModel) => m.lines.map((l) => [l.id, l.link]);
/** Parts add up to their line. */
const partsAddUp = (m: ExplainModel) => { for (const l of m.lines) if (l.parts) expect([l.id, sum(l.parts)]).toEqual([l.id, l.cents]); };
const route = (r: string) => ({ route: r });

/** A database with a payday, a current and a savings account. */
async function start() {
  const { db, raw } = makeTestDb();
  mockDb = db;
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const accountId = await upsertAccount(db, { iban: 'NL00TEST0000000001', provider: 'camt', currency: 'EUR' });
  await db.update(accounts).set({ balanceCents: 200000, balanceAsOf: '2026-09-13', inBudget: 1 });
  await db.insert(accounts).values({ provider: 'camt', iban: 'NL00SAVE0000000002', name: 'Spaar', role: 'savings', inBudget: 0, createdAt: 't' });
  const cost = async (label: string, amountCents: number, dueDay: number, o: Partial<typeof commitments.$inferInsert> = {}) =>
    (await db.insert(commitments).values({ label, amountCents, cadence: 'monthly', dueDay, categoryId: cat.wonen, confirmed: 1, active: 1, ...o }).returning({ id: commitments.id }))[0].id;
  const income = async () => (await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 }).returning({ id: incomeSources.id }))[0].id;
  let n = 0;
  const debit = async (bookingDate: string, cents: number, o: Partial<typeof transactions.$inferInsert> = {}) => {
    n++;
    await db.insert(transactions).values({ accountId, bookingDate, amountCents: -cents, descriptionRaw: `t${n}`, merchantKey: `name:t${n}`, categoryId: cat.boodschappen, source: 'camt', dedupeHash: `h${n}`, createdAt: 't', ...o });
  };
  const buffer = () => db.insert(goals).values({ label: 'Buffer', targetCents: 300000, monthlyContributionCents: 25000, manualBalanceCents: 96000, isBuffer: 1, active: 1 });
  return { db, raw, cat, cost, income, debit, buffer };
}

/** A household where "other" pays a monthly cost on the 22nd: your half, 15,00, is a fixed cost without a page of its own. */
async function sharedCost(db: Db) {
  await db.insert(shareHousehold).values({ id: 'h', name: 'Home', myMemberId: 'me', createdAt: 't' });
  for (const id of ['me', 'other']) await db.insert(shareMembers).values({ id, name: id, color: 'brand', publicKey: 'AAAA', joinedAt: '2026-01-01T09:00:00.000Z' });
  await db.insert(shareSplits).values({ kind: 'commitment', shareId: 's1', payerId: 'other', label: 'Alarm', amountCents: 3000, cadence: 'monthly', dueDay: 22, dueMonth: null, mode: 'equal', since: '2026-02-01', categoryKey: 'wonen' });
}

/** Klarna: an order of 309,00 in three from 18 Sep, of which 103,00 came back: two parts of 103,00 stay, 206,00 owed. */
async function klarna(db: Db) {
  const id = await addLiability(db, { label: 'Klarna', balanceCents: null, instalmentCents: null, dueDay: null });
  const [{ id: receiptId }] = await db.insert(receipts).values({ source: 'mail', merchant: 'Zalando', purchasedAt: '2026-09-11T10:00:00.000Z', totalCents: 30900, status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
  const schedule = ['2026-09-18', '2026-10-18', '2026-11-17'].map((due) => ({ due, amountCents: 10300 }));
  await addLiabilityPurchase(db, { liabilityId: id, merchant: 'Zalando', amountCents: 30900, plan: 'in_3', schedule, source: 'mail', categoryId: null, transactionId: null, receiptId }, NOW);
  await refundPayLater(db, receiptId, 10300, NOW);
  return id;
}

// ---- Left to spend: leftModel over Today's own read ----

interface Variant { yearly?: boolean; many?: boolean; shared?: boolean }
async function leftWorld(v: Variant) {
  const s = await start();
  await s.income();
  await s.buffer();
  const rent = await s.cost('Huur', 100000, 24);
  await s.cost('Odido', 2700, 20);
  if (v.many) for (const [i, label] of ['Ziggo', 'Sport', 'Netflix', 'Krant', 'Water'].entries()) await s.cost(label, 900 - i * 100, 20);
  if (v.yearly) await s.cost('Waterschap', 24000, 12, { cadence: 'yearly', dueMonth: 3 });
  if (v.shared) await sharedCost(s.db);
  await klarna(s.db);
  await s.debit('2026-09-10', 6000);
  return { ...s, rent };
}

describe.each<[string, Variant]>([
  ['with its parts', { yearly: true }],
  ['with more than four parts', { yearly: true, many: true }],
  ["with a member's shared cost", { yearly: true, shared: true }],
  ['without any yearly cost', {}],
])('Left to spend %s', (_name, v) => {
  test("the sheet adds up to Today's figure and every part to its term", async () => {
    const { db } = await leftWorld(v);
    const today = await loadToday(db, { now: NOW, lang: 'en', demo: false, state: null });
    const m = leftModel(today.explain!, 'en');
    expect(m.lines.map((l) => l.id)).toEqual(['income', 'fixed', 'provisions', 'savings', 'instalments', 'variable']);
    const [income, ...terms] = m.lines;
    expect(income.cents - sum(terms)).toBe(m.total!.cents);
    expect(m.total!.cents).toBe(today.hero!.safeCents);
    expect(m.total!.cents).toBe(cycleQuantities(await loadCycleInputs(db, (await currentCycle(db, NOW)).cycle)).safeCents);
    partsAddUp(m);
    expect([line(m, 'fixed').link, line(m, 'provisions').link, line(m, 'savings').link, line(m, 'instalments').link, line(m, 'variable').link])
      .toEqual([route('/plan/fixed'), route('/plan/fixed?filter=yearly'), route('/plan/savings'), route('/plan/outstanding'), route('/money/transactions')]);
  });
});

test('the parts are the fixed costs, the largest first, each with its own page', async () => {
  const { db, rent } = await leftWorld({ yearly: true });
  const m = leftModel((await loadToday(db, { now: NOW, lang: 'en', demo: false, state: null })).explain!, 'en');
  expect(named(line(m, 'fixed').parts)).toEqual([['Rent', 100000], ['Odido', 2700]]);
  expect(line(m, 'fixed').parts![0].link).toEqual(route(`/plan/fixed/${rent}`));
  expect(named(line(m, 'provisions').parts)).toEqual([['Water board', 2000]]);
});

test('more than four fixed costs: four are drawn and the rest counted', async () => {
  const { db } = await leftWorld({ many: true });
  const m = leftModel((await loadToday(db, { now: NOW, lang: 'en', demo: false, state: null })).explain!, 'en');
  const { shown, more } = visibleParts(line(m, 'fixed'));
  expect([shown.map((p) => p.label), more]).toEqual([['Rent', 'Odido', 'Ziggo', 'Sport'], 3]);
});

test("a member's shared cost counts your part and opens Shared costs", async () => {
  const { db } = await leftWorld({ shared: true });
  const m = leftModel((await loadToday(db, { now: NOW, lang: 'en', demo: false, state: null })).explain!, 'en');
  expect(line(m, 'fixed').parts!.find((p) => p.label === 'Alarm')).toEqual({ label: 'Alarm', cents: 1500, link: route('/plan/shared') });
});

test('the savings are the Buffer\'s, or more than that: a saving plan takes its part of this period', async () => {
  const { db } = await leftWorld({});
  const row = async () => line(leftModel((await loadToday(db, { now: NOW, lang: 'en', demo: false, state: null })).explain!, 'en'), 'savings');
  const before = await row();
  expect(before.label).toBe('− Savings (Buffer)');
  await db.insert(goals).values({ label: 'Rome', targetCents: 200000, monthlyContributionCents: 33400, startsOn: '2026-08-24', deadline: '2027-01-24', isBuffer: 0, active: 1 });
  expect(await row()).toMatchObject({ label: '− Savings', cents: before.cents + 33400 });
});

test('without a yearly cost the term is 0 and has no parts', async () => {
  const { db } = await leftWorld({});
  const m = leftModel((await loadToday(db, { now: NOW, lang: 'en', demo: false, state: null })).explain!, 'en');
  expect(line(m, 'provisions')).toMatchObject({ cents: 0 });
  expect(line(m, 'provisions').parts).toBeUndefined();
});

// ---- Due ----

async function dueWorld() {
  const s = await start();
  await s.income();
  const rent = await s.cost('Huur', 100000, 24); // in the next period
  const odido = await s.cost('Odido', 2700, 20);
  // Rows the Due page shows without an amount, both inside the period: a cost whose amount nobody knows, and a contract's notice day.
  await s.cost('Krant', 0, 19, { amountUnknown: 1 });
  await s.cost('Energie', 9000, 1, { endDate: '2026-10-20', noticeDays: 30 }); // its next bill is in the next period
  await sharedCost(s.db);
  const id = await klarna(s.db);
  return { ...s, rent, odido, id };
}

test("Due: what is still to pay before the period ends, with each payment's day and page, adding up to the Due list's total", async () => {
  const { db, odido } = await dueWorld();
  const m = await build('due');
  expect(m.title).toBe('How is this calculated?');
  expect(m.period).toBe('24 Aug – 23 Sep');
  expect(m.lines.map((l) => [l.id, l.label, l.sign, l.cents])).toEqual([['fixed', 'Fixed costs', '+', 4200], ['instalments', 'Instalments due', '+', 10300]]);
  expect(named(line(m, 'fixed').parts)).toEqual([['Odido · 20 Sep', 2700], ['Alarm · 22 Sep', 1500]]);
  expect(line(m, 'fixed').parts!.map((p) => p.link)).toEqual([route(`/plan/fixed/${odido}`), route('/plan/shared')]);
  expect(named(line(m, 'instalments').parts)).toEqual([['Klarna · 18 Sep', 10300]]);
  expect(line(m, 'instalments').parts![0].link).toEqual(route('/plan/outstanding'));
  expect(links(m)).toEqual([['fixed', route('/plan/fixed')], ['instalments', route('/plan/outstanding')]]);
  partsAddUp(m);
  const { items, cycle } = await loadDue(db, NOW);
  expect(items.filter((d) => d.amountCents == null && d.day <= cycle.end).map((d) => d.label).sort()).toEqual(['Energie', 'Krant']); // on the page, not in the sheet
  const screen = buildDue({ items, cycleEnd: cycle.end, lang: 'en', hasBalance: true });
  expect(m.total).toEqual({ label: 'Due this period', cents: screen.periodDueCents });
  expect(sum(m.lines)).toBe(14500);
});

// K-12, P-1: "Left after" takes off more than the payments. The sheet behind the total says what, or nobody can follow the figure.
describe('Due says what Left after takes off besides the payments', () => {
  const noteOf = async (moved: string[], o: { lang?: 'en' | 'nl' | 'ar'; balance?: null; buffer?: boolean; spent?: number; goal?: typeof goals.$inferInsert } = {}) => {
    const s = await start();
    await s.income();
    await s.cost('Odido', 2700, 20);
    if (o.buffer !== false) await s.buffer();
    if (o.goal) await s.db.insert(goals).values(o.goal);
    for (const day of moved) await s.debit(day, 25000, { categoryId: s.cat.sparen });
    if (o.spent) await s.debit('2026-09-01', o.spent);
    if (o.balance === null) await s.db.update(accounts).set({ balanceCents: null });
    const { q } = await loadDue(s.db, NOW);
    return { note: (await build('due', { lang: o.lang })).note, perDay: formatCents(q.perDayCents, { lang: o.lang ?? 'en' }) };
  };
  test('the amount per day, and the savings still to be moved', async () => {
    const r = await noteOf([]);
    expect(r.note).toBe(`Left after also takes off ${r.perDay} per day, and €250.00 that has yet to go to savings.`);
  });
  test('moved already: those of the next payday', async () => {
    const r = await noteOf(['2026-08-25']);
    expect(r.note).toBe(`Left after also takes off ${r.perDay} per day, and €250.00 for savings on 24 Sep.`);
  });
  test('a saving plan is no transfer that is asked for: it has a sentence of its own, also before its first payday', async () => {
    const plan = (startsOn: string, deadline: string) => ({ label: 'Rome', targetCents: 60000, monthlyContributionCents: 10000, startsOn, deadline, active: 1 });
    const now = await noteOf([], { goal: plan('2026-08-24', '2027-01-24') });
    expect(now.note).toBe(`Left after also takes off ${now.perDay} per day, and €250.00 that has yet to go to savings. €100.00 is put aside for Rome, so it comes off.`);
    const next = await noteOf(['2026-08-25'], { goal: plan('2026-09-24', '2027-02-24') });
    expect(next.note).toBe(`Left after also takes off ${next.perDay} per day, and €250.00 for savings on 24 Sep. You are putting €100.00 a period aside for Rome.`);
  });
  test('no savings: the amount per day alone; no balance: there is no Left after', async () => {
    const r = await noteOf([], { buffer: false });
    expect(r.note).toBe(`Left after also takes off ${r.perDay} per day.`);
    expect((await noteOf([], { balance: null })).note).toBeUndefined();
  });
  test('nothing is left for daily life: the savings alone, and without those no line (M-3)', async () => {
    const spent = 400000;
    expect((await noteOf([], { spent })).note).toBe('Left after also takes off €250.00 that has yet to go to savings.');
    expect((await noteOf(['2026-08-25'], { spent })).note).toBe('Left after also takes off €250.00 for savings on 24 Sep.');
    expect((await noteOf([], { spent, buffer: false })).note).toBeUndefined();
    expect((await noteOf([], { spent, lang: 'nl' })).note).toBe('In Daarna over is ook € 250,00 afgetrokken die nog naar sparen moet.');
    expect((await noteOf(['2026-08-25'], { spent, lang: 'nl' })).note).toBe('In Daarna over is ook € 250,00 afgetrokken voor sparen op 24 sep.');
    for (const moved of [[], ['2026-08-25']]) expect((await noteOf(moved, { spent, lang: 'ar' })).note).toMatch(/^«يتبقى بعده»[^A-Za-z]*$/);
  });
  test('in Dutch and in Arabic', async () => {
    const nl = await noteOf([], { lang: 'nl' }), later = await noteOf(['2026-08-25'], { lang: 'nl' });
    expect(nl.note).toBe(`In Daarna over is ook ${nl.perDay} per dag afgetrokken, en € 250,00 die nog naar sparen moet.`);
    expect(later.note).toBe(`In Daarna over is ook ${later.perDay} per dag afgetrokken, en € 250,00 voor sparen op 24 sep.`);
    const ar = (await noteOf(['2026-08-25'], { lang: 'ar' })).note!;
    expect(ar).toMatch(/^«يتبقى بعده»/);
    expect(ar).not.toMatch(/[A-Za-z]{2}/);
  });
});

test('Due with nothing ahead: both lines are 0 without parts', async () => {
  await start();
  const m = await build('due');
  expect(m.lines.map((l) => [l.id, l.cents, l.parts])).toEqual([['fixed', 0, []], ['instalments', 0, []]]);
  expect(m.total!.cents).toBe(0);
});

// ---- Outstanding ----

async function outstandingWorld() {
  const s = await start();
  await klarna(s.db); // refunded: 206,00
  await addLiability(s.db, { label: 'Riverty', balanceCents: null, instalmentCents: null, dueDay: null }); // unknown
  await addLiability(s.db, { label: 'ICS', balanceCents: 5000, instalmentCents: 2000, dueDay: 8 }); // typed
  await addLiability(s.db, { label: 'Zalando', balanceCents: 0, instalmentCents: null, dueDay: null }); // paid off
  return s;
}

test('Outstanding: each provider with what is owed and its next instalment, adding up to the total of the tile and the screen', async () => {
  const { db } = await outstandingWorld();
  const m = await build('outstanding');
  expect(m.period).toBeUndefined();
  expect(m.lines.map((l) => [l.label, l.cents, l.details])).toEqual([
    ['Klarna', 20600, ['Next instalment · 18 Sep · €103.00']],
    ['Riverty', 0, ['balance unknown · Edit']],
    ['ICS', 5000, ['Next instalment · 8 Oct · €20.00']],
  ]);
  expect(m.lines.map((l) => l.link)).toEqual(Array(3).fill(route('/plan/outstanding')));
  expect(m.total).toEqual({ label: 'Outstanding', cents: 25600 });
  expect(sum(m.lines)).toBe(25600);
  const tile = (await loadCycleInputs(db, (await currentCycle(db, NOW)).cycle)).liabilitiesCents;
  const screen = buildLiabilities({ now: NOW, lang: 'en', demo: false, liabilities: await listLiabilities(db, NOW), purchases: [] });
  expect([tile, sum(screen.liabilities.map((l) => ({ cents: l.outstandingCents })))]).toEqual([25600, 25600]);
});

test('an unknown balance is said so in Dutch too', async () => {
  await outstandingWorld();
  const m = await build('outstanding', { lang: 'nl' });
  expect(m.lines[1].details).toEqual([t('balance-unknown-edit', 'nl')]);
});

// ---- Health ----

test("Health: the amounts behind the card's four figures, after the income they are shares of; no total", async () => {
  const s = await start();
  const src = await s.income();
  await s.buffer();
  await s.cost('Huur', 100000, 24);
  await s.cost('Odido', 2700, 20);
  await s.db.insert(budgets).values({ categoryId: s.cat.uiteten, limitCents: 20000, createdAt: 't' });
  await s.debit('2026-08-24', -330000, { categoryId: s.cat.inkomen, incomeSourceId: src });
  await s.debit('2026-09-02', 25000, { categoryId: s.cat.sparen, counterpartyIban: 'NL00SAVE0000000002' });
  await s.debit('2026-09-12', 9600, { categoryId: s.cat.uiteten });
  const m = await build('health');
  expect(m.total).toBeUndefined();
  expect(m.period).toBe('24 Aug – 23 Sep');
  expect(m.lines.map((l) => [l.id, l.label, l.sign, l.cents])).toEqual([
    ['income', 'Income received', '', 330000], ['savings-rate', 'Moved to savings', '', 25000], ['buffer', 'Buffer', '', 96000],
    ['fixed-ratio', 'Fixed costs', '', 102700], ['discretionary', 'Discretionary', '', 9600],
  ]);
  expect(links(m)).toEqual([['income', route('/plan/income')], ['savings-rate', route('/plan/savings')], ['buffer', route('/plan/savings')], ['fixed-ratio', route('/plan/fixed')], ['discretionary', route('/money')]]);
  // The card's last point and the sheet say the same.
  const cards = (await getHealthSeries(s.db, false, (await currentCycle(s.db, NOW)).cycle)).map((c) => tr(c.value, 'en'));
  expect(cards).toEqual(['8 %', '0.9 mo', '31 %', '3 %']);
  expect(m.lines.slice(1).map((l) => l.details)).toEqual([['8 % of income received'], ['0.9 months of usual costs', 'Fixed costs · €1,027.00', 'Usual variable spending · €0.00'], ['31 % of income received'], ['3 % of income received']]);
});

test('Health with no income and no closed period: the lines stand, the shares of nothing are 0 %', async () => {
  const s = await start();
  await s.buffer();
  await s.cost('Huur', 100000, 24);
  const m = await build('health');
  expect(m.lines.map((l) => l.cents)).toEqual([0, 0, 96000, 100000, 0]);
  expect(m.lines.slice(1).map((l) => l.details)).toEqual([['0 % of income received'], ['1.0 months of usual costs', 'Fixed costs · €1,000.00', 'Usual variable spending · €0.00'], ['0 % of income received'], ['0 % of income received']]);
});

test('the Buffer is measured against the fixed costs and the usual variable spending of the last closed periods, and the sheet names both', async () => {
  const s = await start();
  await s.income();
  await s.buffer();
  await s.cost('Huur', 100000, 24);
  for (const [i, spentCents] of [40000, 60000, 50000].entries()) {
    const summary = { variable: { spentCents, byCategory: [] } } as unknown as CycleSummary; // what the reader takes from a closed period
    await s.db.insert(cycles).values({ startDate: `2026-0${5 + i}-24`, endDate: `2026-0${6 + i}-23`, expectedIncomeCents: 330000, closed: 1, summaryJson: JSON.stringify(summary) });
  }
  const m = await build('health');
  expect(line(m, 'buffer')).toMatchObject({ cents: 96000, details: ['0.6 months of usual costs', 'Fixed costs · €1,000.00', 'Usual variable spending · €500.00'] }); // 960 / 1.500
  expect(line(await build('health', { lang: 'nl' }), 'buffer').details).toEqual(['0,6 maanden gewone kosten', 'Vaste lasten · € 1.000,00', 'Gewone variabele uitgaven · € 500,00']);
  expect(line(await build('health', { lang: 'ar' }), 'buffer').details!.join()).not.toMatch(/[a-z]/i);
});

// ---- the demo: each sheet shows its frame's figures ----

async function demo() {
  const { db } = makeTestDb();
  mockDb = db;
  await seedDemo(db, null);
  return db;
}
const demoBuild = (kind: BuiltExplainKind) => build(kind, { demo: true, now: demoNow(null) });

test('demo Left to spend (sh-explain)', async () => {
  const db = await demo();
  const m = leftModel((await loadToday(db, { now: demoNow(null), lang: 'en', demo: true, state: null })).explain!, 'en');
  expect(m.lines.map((l) => [l.label, l.cents])).toEqual([['Income this period', 330000], ['− Fixed costs', 183000], ['− Yearly fixed costs', 16500], ['− Savings (Buffer)', 25000], ['− Instalments due', 10300], ['− Variable spent', 64270]]);
  const fixed = visibleParts(line(m, 'fixed'));
  expect([named(fixed.shown), fixed.more]).toEqual([[['Rent', 115000], ['Energy · Eneco', 14500], ['Health insurance', 14200], ['Municipality', 9500]], 10]);
  expect(named(line(m, 'provisions').parts)).toEqual([['Holiday', 10000], ['MOT & maintenance', 3300], ['Health excess', 3200]]);
  expect(line(m, 'instalments').details).toEqual(['Klarna · Zalando · 5 Sep · €103.00']);
  partsAddUp(m);
  expect(m.total!.cents).toBe(30930);
});

test('demo Due, Outstanding and Health', async () => {
  await demo();
  const due = await demoBuild('due');
  expect([due.period, due.lines.map((l) => l.cents), due.total!.cents]).toEqual(['24 Aug – 23 Sep', [2700, 0], 2700]);
  expect(line(due, 'fixed').parts).toEqual([{ label: 'Odido · 15 Sep', cents: 2700, link: route('/plan/fixed/3') }]);
  expect(due.note).toBe('Left after also takes off €28.12 per day, and €250.00 for savings on 24 Sep.');
  const owed = await demoBuild('outstanding');
  expect(owed.lines.map((l) => [l.label, l.cents, l.details])).toEqual([['Klarna', 41200, ['Next instalment · 5 Oct · €103.00']]]);
  expect(owed.total!.cents).toBe(41200);
  const health = await demoBuild('health');
  expect(health.period).toBe('24 Aug – 23 Sep');
  expect(health.lines.map((l) => [l.label, l.cents, l.details?.[0]])).toEqual([
    ['Income received', 330000, undefined], ['Moved to savings', 25000, '8 % of income received'], ['Buffer', 96000, '0.4 months of usual costs'],
    ['Fixed costs', 183000, '55 % of income received'], ['Discretionary', 28970, '9 % of income received'],
  ]);
  // 960 over 1.830 and 570 is 0,4: both parts are named (ruling T8-a).
  expect(line(health, 'buffer').details).toEqual(['0.4 months of usual costs', 'Fixed costs · €1,830.00', 'Usual variable spending · €570.00']);
});

test('each new sheet reads within the statement budget, and refreshes with what it reads', async () => {
  const s = await start();
  await s.income();
  await s.cost('Odido', 2700, 20);
  await klarna(s.db);
  for (const kind of ['due', 'outstanding', 'health'] as const) {
    const spy = jest.spyOn(s.raw, 'prepare');
    await build(kind);
    expect([kind, spy.mock.calls.length > 0]).toEqual([kind, true]);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(15);
    spy.mockRestore();
  }
  expect(QUERY_READS.explain).toEqual(expect.arrayContaining(['cycles', 'mail']));
});

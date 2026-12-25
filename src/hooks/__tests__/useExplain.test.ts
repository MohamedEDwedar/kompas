import { seedMoney } from '@/data/__tests__/moneyFixture';
import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { shareSettlements, shareSplits } from '@/data/schema';
import { addMember, createHouseholdRow } from '@/sharing/repo';
import { setShared } from '@/sharing/shareTarget';
import type { ExplainLine, ExplainModel } from '@/engine/explain';
import { THIS_PERIOD } from '@/engine/period';
import { useOverlay } from '@/state/overlay';
import { arText } from '@/test-utils/arabic';
import { EXPLAIN_BUILDERS, leftModel, useExplain, type BuiltExplainKind } from '../useExplain';
import { periodEnv } from '../useResolvedPeriod';
import { rootsReading, WRITE_AREAS } from '../queryKeys';

let mockDb: unknown;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

const NOW = new Date('2026-09-13T12:00:00+02:00');
const build = async (kind: BuiltExplainKind, props: Record<string, unknown> = {}, o: { demo?: boolean; lang?: 'en' | 'nl' | 'ar' } = {}) =>
  (await EXPLAIN_BUILDERS[kind]({ sel: THIS_PERIOD, now: NOW, lang: o.lang ?? 'en', demo: o.demo ?? false, props })) as ExplainModel;
const byId = (m: ExplainModel, id: string) => m.lines.find((l) => l.id === id) as ExplainLine;
const partsOf = (m: ExplainModel, id: string) => (byId(m, id).parts ?? []).map((p) => [p.label, p.cents]);
const partSum = (l: ExplainLine) => (l.parts ?? []).reduce((a, p) => a + p.cents, 0);
// Plus lines add, minus lines subtract.
const sumOfLines = (lines: ExplainLine[]) => lines.reduce((a, l) => a + (l.sign === '−' ? -l.cents : l.cents), 0);
const KINDS = ['in', 'out', 'spent', 'kept'] as const;

async function ledger() {
  const { db, raw } = makeTestDb();
  const seeded = await seedMoney(db);
  await setSetting(db, 'payday', 24);
  mockDb = db;
  return { db, raw, ...seeded };
}

test('Kept: In, minus Fixed, minus Variable; Saved after the total and the transfers note', async () => {
  await ledger();
  const m = await build('kept');
  expect(m.title).toBe('How is this calculated?');
  expect(m.period).toBe('24 Aug – 23 Sep');
  expect(m.lines.map((l) => [l.id, l.label, l.sign, l.cents])).toEqual([['in', 'In', '+', 300000], ['fixed', 'Fixed costs', '−', 100000], ['variable', 'Variable spending', '−', 7000]]);
  expect(m.total).toEqual({ label: 'Kept', cents: 193000 });
  expect(m.foot).toEqual({ label: 'Saved to your own savings', cents: 20000 });
  expect(m.note).toBe('Transfers between your own accounts are not counted');
  expect(byId(m, 'in').link).toEqual({ route: '/money/transactions' });
  expect(byId(m, 'fixed').link).toEqual({ route: '/plan/fixed' });
  expect(byId(m, 'variable').link).toEqual({ route: '/money' });
  expect(byId(m, 'variable').parts).toEqual([{ label: 'Groceries', cents: 4000, link: { route: '/money/category/boodschappen' } }, { label: 'Eating out', cents: 3000, link: { route: '/money/category/uiteten' } }]);
});

test('in a household Out is your share: what you paid for the others stands after the total and opens Shared, with why (P-3)', async () => {
  const { db, tx } = await ledger();
  const [ME, SARA, CAS] = ['a', 'b', 'c'].map((x) => x.repeat(32));
  await createHouseholdRow(db, { name: 'Thuis', myMemberId: ME, now: NOW });
  await addMember(db, { id: ME, name: 'Mohamed', color: 'brand', publicKey: 'AAAA', joinedAt: '2026-08-01T00:00:00.000Z' });
  await addMember(db, { id: SARA, name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: '2026-08-02T00:00:00.000Z' });
  const id = await tx('2026-09-08', -6000, 'name:jumbo', { category: 'boodschappen' });
  expect((await build('kept')).beside).toBeUndefined(); // nothing is shared yet
  await setShared(db, { kind: 'transaction', id }, true, {}, NOW);
  let m = await build('kept');
  expect([byId(m, 'variable').cents, m.total!.cents]).toEqual([10000, 190000]); // 7,000 and my half of 6,000
  expect(m.beside).toEqual({ label: 'Paid for ⁨Sara⁩', cents: 3000, link: { route: '/plan/shared' } });
  expect(m.note).toEqual(['Out counts only your share.', 'Transfers between your own accounts are not counted']);
  expect((await build('out')).beside).toEqual(m.beside);
  expect((await build('in')).beside).toBeUndefined();
  await db.insert(shareSettlements).values({ fromId: SARA, toId: ME, amountCents: 3000, day: '2026-09-09', createdAt: NOW.toISOString(), transactionId: await tx('2026-09-09', 3000, 'iban:NL00BANK0000000003', { category: 'overig' }) });
  expect((await build('kept')).beside!.cents).toBe(3000); // settling up takes nothing off what was paid
  await addMember(db, { id: CAS, name: 'Cas', color: 'koffie', publicKey: 'AAAA', joinedAt: '2026-08-03T00:00:00.000Z' });
  m = await build('kept');
  expect(m.beside!.label).toBe('Paid for ⁨the others⁩');
});

test('a fixed cost paid in a variable category is a part of Fixed costs, so a line and its parts agree', async () => {
  const { tx, rent } = await ledger();
  await tx('2026-09-08', -2500, 'name:ah', { category: 'boodschappen', commitmentId: rent });
  const m = await build('out');
  expect(partsOf(m, 'fixed')).toEqual([['Housing', 100000], ['Groceries', 2500]]);
  expect(partsOf(m, 'variable')).toEqual([['Groceries', 4000], ['Eating out', 3000]]);
  expect([byId(m, 'fixed').cents, byId(m, 'variable').cents, m.total!.cents]).toEqual([102500, 7000, 109500]);
});

test('lines add up to the total, and parts to their line, to the cent, in every kind and scope', async () => {
  const { db, tx, rent } = await ledger();
  await tx('2026-09-08', -2501, 'name:ah', { category: 'boodschappen', commitmentId: rent });
  await tx('2026-09-09', -733, 'name:onbekend'); // nobody sorted it: Other
  await tx('2026-09-10', 9999, 'name:kleding', { category: 'kleding' }); // only a refund: a part below zero
  await db.insert(shareSplits).values({ kind: 'commitment', attachedId: rent, label: 'Huur', amountCents: 100000, payerId: 'me', mode: 'equal', since: '2026-01-01' });
  for (const scope of ['all', 'mine', 'shared'] as const) {
    for (const kind of KINDS) {
      const m = await build(kind, { scope });
      expect([kind, scope, sumOfLines(m.lines)]).toEqual([kind, scope, m.total!.cents]);
      for (const l of m.lines) if (l.parts) expect([kind, scope, l.id, partSum(l)]).toEqual([kind, scope, l.id, l.cents]);
    }
  }
  expect((await build('out', { scope: 'shared' })).total!.cents).toBe(102501);
  expect(partsOf(await build('out'), 'variable')).toContainEqual(['Clothing', -9999]);
});

test('a refund is a part of Variable below zero, never a part of In', async () => {
  const { tx } = await ledger();
  await tx('2026-09-09', 8000, 'name:zalando', { category: 'terugbetaling' });
  const m = await build('kept');
  expect(m.lines.map((l) => [l.id, l.cents])).toEqual([['in', 300000], ['fixed', 100000], ['variable', -1000]]);
  expect(partsOf(m, 'variable')).toEqual([['Groceries', 4000], ['Eating out', 3000], ['Refund', -8000]]);
  expect(m.total!.cents).toBe(201000);
});

test('Out and Spent add the two Out lines; In is one line without a note', async () => {
  await ledger();
  const out = await build('out');
  expect(out.lines.map((l) => [l.id, l.sign])).toEqual([['fixed', '+'], ['variable', '+']]);
  expect(out.total).toEqual({ label: 'Out', cents: 107000 });
  expect(out.foot).toBeUndefined();
  expect(out.note).toBe('Transfers between your own accounts are not counted');
  expect(await build('spent')).toEqual(out);
  const inn = await build('in');
  expect(inn.lines.map((l) => l.id)).toEqual(['in']);
  expect(inn.total).toEqual({ label: 'In', cents: 300000 });
  expect(inn.note).toBeUndefined();
});

test('category names and the fallback Other are translated', async () => {
  const { tx } = await ledger();
  await tx('2026-09-09', -100, 'name:onbekend');
  expect(partsOf(await build('out', {}, { lang: 'nl' }), 'variable').map((p) => p[0])).toEqual(['Boodschappen', 'Uit eten', 'Overig']);
  expect(partsOf(await build('out'), 'variable').map((p) => p[0])).toContain('Other');
});

test('a sheet costs at most three statements', async () => {
  const { raw } = await ledger();
  const spy = jest.spyOn(raw, 'prepare');
  await build('kept');
  expect(spy.mock.calls.length).toBeGreaterThan(0); // the spy sees the statements
  expect(spy.mock.calls.length).toBeLessThanOrEqual(3);
});

// Checked by `tsc --noEmit`: each @ts-expect-error fails the type check if its line starts to compile.
test('an unknown kind does not type-check', () => {
  const never = () => {
    // @ts-expect-error
    useOverlay.getState().openSheet('explain', { kind: 'nope' });
    // @ts-expect-error
    useExplain('nope');
  };
  expect(never).toBeDefined();
});

test('an empty ledger reads zero everywhere', async () => {
  mockDb = makeTestDb().db;
  const m = await build('kept');
  expect([m.total!.cents, ...m.lines.map((l) => l.cents)]).toEqual([0, 0, 0, 0]);
  expect(byId(m, 'fixed').parts).toEqual([]);
});

test('demo shows the figures of the frame without reading the database', async () => {
  mockDb = undefined;
  const m = await build('kept', {}, { demo: true });
  expect(m.period).toBe('24 Aug – 23 Sep');
  expect(m.lines.map((l) => l.cents)).toEqual([330000, 183000, 64270]);
  expect(partsOf(m, 'fixed')).toEqual([['Housing', 143667], ['Insurance', 25334], ['Subscriptions', 13999]]);
  expect(partsOf(m, 'variable').slice(0, 4)).toEqual([['Groceries', 31200], ['Clothing', 9600], ['Eating out', 9600], ['Delivery', 4400]]);
  expect(byId(m, 'variable').parts).toHaveLength(7);
  for (const l of m.lines) if (l.parts) expect(partSum(l)).toBe(l.cents);
  expect([m.total!.cents, sumOfLines(m.lines), m.foot?.cents]).toEqual([82730, 82730, 25000]);
  expect([m.beside?.label, m.beside?.cents]).toEqual(['Paid for ⁨Sara⁩', 62066]);
});

test('periodEnv: the payday, today and the first booking', async () => {
  const { db } = await ledger();
  expect(await periodEnv(db, NOW)).toMatchObject({ payday: 24, today: '2026-09-13', firstBooking: '2026-07-24' });
});

test('a changed transaction, category or split refreshes an open sheet', () => {
  for (const kind of ['setCategory', 'categorySeed', 'splitEdit', 'planEdit', 'import', 'bank'] as const) {
    expect([kind, rootsReading(WRITE_AREAS[kind]).includes('explain')]).toEqual([kind, true]);
  }
});

const terms = { incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableCents: 64270, instalmentsCents: 10300, instalments: [{ label: 'Klarna · bol.com', date: '2026-10-05', amountCents: 10300 }], freeCents: 30930, perDayCents: 2812, days: 11 };

test('Today: the rows of the sheet as data, with their links, and the instalments only when some are due', () => {
  const m = leftModel(terms, 'en');
  expect(m.lines.map((l) => [l.label, l.sign, l.cents, l.link])).toEqual([
    ['Income this period', '', 330000, { sheet: 'income' }],
    ['− Fixed costs', '', 183000, { route: '/plan/fixed' }],
    ['− Yearly fixed costs', '', 16500, { route: '/plan/fixed?filter=yearly' }],
    ['− Savings (Buffer)', '', 25000, { route: '/plan/savings' }],
    ['− Instalments due', '', 10300, { route: '/plan/outstanding' }],
    ['− Variable spent', '', 64270, { route: '/money/transactions' }],
  ]);
  expect(m.lines[4].details).toEqual(['Klarna · bol.com · 5 Oct · €103.00']);
  expect(m.total).toEqual({ label: 'Left to spend', cents: 30930 });
  expect(m.foot).toEqual({ label: 'Per day, 11 days', cents: 2812 });
  expect(m.period).toBeUndefined();
  expect(leftModel({ ...terms, instalmentsCents: 0, instalments: [] }, 'en').lines.map((l) => l.id)).not.toContain('instalments');
  // Below zero (C8): the others took over more of a shared order whose parts fell due. The rows still have to add up.
  expect(byId(leftModel({ ...terms, instalmentsCents: -6180, instalments: [{ label: 'Klarna · Shop', date: '2026-12-20', amountCents: -6180 }] }, 'en'), 'instalments').cents).toBe(-6180);
  expect(leftModel(terms, 'ar').foot?.label).toBe(arText('في اليوم، ١١ يومًا'));
});

test("Today: a member's payment that waits for an answer is named under Income and is in no figure (G-4)", () => {
  const m = leftModel({ ...terms, asked: [{ name: 'Sara', cents: 50000 }] }, 'en');
  expect(byId(m, 'income')).toMatchObject({ cents: 330000, aside: [{ label: 'From ⁨Sara⁩, not counted until you choose', cents: 50000, link: { route: '/plan/shared' } }] });
  expect(m.total!.cents).toBe(30930);
  expect(byId(leftModel(terms, 'en'), 'income').aside).toBeUndefined();
});

test("Today: the costs behind its two fixed terms are parts, each with its page; another member's opens Shared costs", () => {
  const m = leftModel({ ...terms, fixedParts: [{ id: 4, label: 'Huur', cents: 182000 }, { id: -1, label: 'Alarm', cents: 1000 }], yearlyParts: [] }, 'en');
  expect(byId(m, 'fixed').parts).toEqual([{ label: 'Rent', cents: 182000, link: { route: '/plan/fixed/4' } }, { label: 'Alarm', cents: 1000, link: { route: '/plan/shared' } }]);
  expect(byId(m, 'provisions').parts).toBeUndefined();
});

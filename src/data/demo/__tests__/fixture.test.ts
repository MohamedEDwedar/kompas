import Database from 'better-sqlite3';
import { fixture } from '../fixture';
import { states as overlays, type DemoState } from '../states';
import { ORDER, seedDemo } from '../seed';
import { schema } from '../../schema';
import { DEMO_LEFT_PARTS, DEMO_SET_ASIDE_CENTS } from '../shared';
import { reserveOf, type CommitmentRow } from '@/engine/budget';
import { estimateOf } from '@/engine/fixedContract';
import { makeTestDb } from '../../__tests__/testDb';

test('accounts: ABN current, ABN savings (Buffer), bunq', () => {
  expect(fixture.accounts!.map((a) => a.name)).toEqual([
    'ABN AMRO betaal',
    'ABN AMRO spaar',
    'bunq',
  ]);
});

test('in-budget balances sum to the Today balance row (€ 2.052,55)', () => {
  const inBudget = fixture.accounts!.filter((a) => a.inBudget).reduce((a, x) => a + (x.balanceCents ?? 0), 0);
  expect(inBudget).toBe(205255);
});

test('budgets match the prototype BUDGETS table', () => {
  const byKey = Object.fromEntries(fixture.budgets!.map((b) => [b.categoryId, b.limitCents]));
  expect(Object.values(byKey).sort((a, b) => a - b)).toEqual([4000, 6000, 8000, 9000, 12000, 15000, 48000]);
});

test('fixed costs due this cycle total € 1.830 with € 680 paid', () => {
  const costs = fixture.commitments!.filter((c) => c.cadence !== 'yearly'); // a yearly cost is set aside for instead (Clarity C6)
  const due = costs.filter((c) => c.active).reduce((a, c) => a + c.amountCents, 0);
  expect(costs.length).toBe(14);
  expect(due).toBe(183000);
  const paid = fixture
    .transactions!.filter((t) => t.commitmentId != null && t.bookingDate! >= '2026-08-24' && t.bookingDate! < '2026-09-24')
    .reduce((a, t) => a - t.amountCents, 0);
  expect(paid).toBe(68000);
});

test('income, the reserve of the yearly costs and savings match the plan screens', () => {
  // Scoped to the open cycle (2026-08-24 – 2026-09-23), like the fixed-costs test above — the fixture
  // also carries 3 earlier income transactions now (PlanIncome's "Gezien" list, task-5-fix1.md ruling R4),
  // so an unscoped filter would sum every historical credit instead of just this cycle's salary.
  const credits = fixture
    .transactions!.filter((t) => t.incomeSourceId != null && t.bookingDate! >= '2026-08-24' && t.bookingDate! < '2026-09-24')
    .reduce((a, t) => a + t.amountCents, 0);
  expect(credits).toBe(330000);
  expect(fixture.commitments!.filter((c) => c.cadence === 'yearly').reduce((a, c) => a + (c.reserveCents ?? 0), 0)).toBe(16500);
  const buffer = fixture.goals!.find((g) => g.isBuffer)!;
  expect([buffer.targetCents, buffer.monthlyContributionCents, buffer.manualBalanceCents]).toEqual([300000, 25000, 96000]);
});

// Clarity C6: the three provisions are yearly fixed costs, as migration 0045 makes them on a phone.
test('the yearly costs are estimates with a reserve of their own, outside the Fixed costs list, and no provision or calendar cost is left', () => {
  const yearly = fixture.commitments!.filter((c) => c.cadence === 'yearly');
  expect(yearly.map((c) => [c.id, c.label, c.amountCents, c.dueMonth, c.reserveCents, c.showInFixed, c.merchantKey])).toEqual([
    [15, 'Vakantie', 120000, 7, 10000, 0, 'calendar:vakantie'], [16, 'Eigen risico', 38500, 1, 3200, 0, 'calendar:eigen-risico'], [17, 'APK & onderhoud', 40000, 4, 3300, 0, 'calendar:apk-onderhoud'],
  ]);
  expect(yearly.every((c) => c.confirmed && c.active && estimateOf(c))).toBe(true);
  expect(fixture.provisions).toEqual([]);
  expect(fixture.calendarEvents!.filter((e) => e.kind === 'cost')).toEqual([]);
});

test('each cost of the demo is in one term of Left to spend: 14 make 1.830, the three yearly ones 165', () => {
  // The engine's rule over every row: the two quarterly costs are in the 1.830 in full, so they set nothing aside.
  expect(fixture.commitments!.filter((c) => reserveOf(c as unknown as CommitmentRow) > 0).map((c) => c.id)).toEqual([15, 16, 17]);
  const sum = (parts: { cents: number }[]) => parts.reduce((a, p) => a + p.cents, 0);
  expect([sum(DEMO_LEFT_PARTS.fixedParts), sum(DEMO_LEFT_PARTS.yearlyParts), DEMO_SET_ASIDE_CENTS]).toEqual([183000, 16500, 16500]);
  // Sheet/Explain draws the first four and counts the rest.
  expect(DEMO_LEFT_PARTS.fixedParts).toHaveLength(14);
  expect(DEMO_LEFT_PARTS.fixedParts.slice(0, 4).map((p) => [p.id, p.label, p.cents])).toEqual([[1, 'Huur', 115000], [2, 'Energie · Eneco', 14500], [7, 'Zorgverzekering', 14200], [4, 'Gemeente', 9500]]);
  expect(DEMO_LEFT_PARTS.yearlyParts.map((p) => [p.id, p.label, p.cents])).toEqual([[15, 'Vakantie', 10000], [17, 'APK & onderhoud', 3300], [16, 'Eigen risico', 3200]]);
});

test('variable spend per category matches the prototype rulers', () => {
  const spent = (categoryId: number) =>
    fixture
      .transactions!.filter(
        (t) =>
          t.categoryId === categoryId &&
          t.amountCents < 0 &&
          t.commitmentId == null &&
          t.bookingDate! >= '2026-08-24' &&
          t.bookingDate! < '2026-09-24',
      )
      .reduce((a, t) => a - t.amountCents, 0);
  expect([1, 2, 3, 4, 5, 6, 7].map(spent)).toEqual([31200, 9600, 4400, 3100, 4100, 9600, 2270]);
  expect([1, 2, 3, 4, 5, 6, 7].reduce((a, c) => a + spent(c), 0)).toBe(64270);
});

test('setup overlay empties transactions and unsets payday', () => {
  const f = overlays.setup(fixture);
  expect(f.transactions).toEqual([]);
  expect(f.settings!.find((s) => s.key === 'payday')).toBeUndefined();
});

test('negative overlay adds € 496,40 of extra variable spend and a stale balance', () => {
  const extra = overlays.negative(fixture).transactions!.length - fixture.transactions!.length;
  expect(extra).toBe(1);
  const added = overlays.negative(fixture).transactions!.at(-1)!;
  expect(added.amountCents).toBe(-49640);
  const abn = overlays.negative(fixture).accounts!.find((a) => a.id === 1)!;
  expect([abn.balanceCents, abn.balanceAsOf]).toEqual([94000, '2026-09-10']);
});

test('nopayday overlay unsets payday and takes bunq out of budget scope', () => {
  const f = overlays.nopayday(fixture);
  expect(f.settings!.find((s) => s.key === 'payday')).toBeUndefined();
  // Screen/Today-NoPayday's € 1.812,40 is the in-budget sum with only ABN counted — this state's story
  // is "just connected, budget scope not set up yet", so bunq (still present, balance untouched) isn't
  // marked in-budget here, unlike the base fixture's two-account € 2.052,55 sum.
  expect(f.accounts!.find((a) => a.id === 3)!.inBudget).toBe(0);
  const inBudget = f.accounts!.filter((a) => a.inBudget).reduce((a, x) => a + (x.balanceCents ?? 0), 0);
  expect(inBudget).toBe(181240);
});

test('negative overlay makes the in-budget balance € 940,00', () => {
  const inBudget = overlays
    .negative(fixture)
    .accounts!.filter((a) => a.inBudget)
    .reduce((a, x) => a + (x.balanceCents ?? 0), 0);
  expect(inBudget).toBe(94000);
});

test('payday overlay opens the next cycle: salary in, one small debit, balance moved', () => {
  const f = overlays.payday(fixture);
  const added = f.transactions!.slice(fixture.transactions!.length);
  expect(added.map((t) => t.amountCents)).toEqual([330000, -5000]);
  const abn = f.accounts!.find((a) => a.id === 1)!;
  expect([abn.balanceCents, abn.balanceAsOf]).toEqual([506240, '2026-09-27']);
  expect(f.settings!.find((s) => s.key === 'lastSyncAt')!.value).toBe('"2026-09-27T07:00:00.000Z"');
});

/*
 * Seeding proof: the same seedDemo that the app runs, against the real migration in better-sqlite3 with
 * foreign keys on. expo-sqlite has no Node build; there is no shim here — seedDemo issues its own manual
 * BEGIN/COMMIT (ruling E) instead of drizzle's `db.transaction`, because better-sqlite3 is synchronous and
 * would commit before an async callback resolves.
 */
const tableName = (k: string) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const counts = (raw: InstanceType<typeof Database>) =>
  Object.fromEntries(
    ORDER.map((k) => [k, (raw.prepare(`SELECT count(*) AS n FROM "${tableName(k)}"`).get() as { n: number }).n]),
  );

const STATES: (DemoState | null)[] = [null, 'setup', 'payday', 'negative', 'nopayday', 'empty', 'processing', 'failed', 'missing', 'price-rise', 'budget', 'consent-soon', 'consent-expired', 'status', 'nomonth', 'saving'];

test.each(STATES)('seedDemo(%s) writes the fixture without breaking a foreign key', async (state) => {
  const { raw, db } = makeTestDb();
  await seedDemo(db, state);
  expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  const expected = state ? overlays[state](fixture) : fixture;
  expect(counts(raw)).toEqual(Object.fromEntries(ORDER.map((k) => [k, expected[k]?.length ?? 0])));
  raw.close();
});

test('seedDemo is idempotent: re-seeding replaces rather than duplicates', async () => {
  const { raw, db } = makeTestDb();
  await seedDemo(db, null);
  await seedDemo(db, 'negative');
  await seedDemo(db, null);
  expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  const n = raw.prepare('SELECT count(*) AS n FROM transactions').get() as { n: number };
  expect(n.n).toBe(fixture.transactions!.length);
  raw.close();
});

test('the seed order covers every table in the schema exactly once', () => {
  expect([...ORDER].sort()).toEqual(Object.keys(schema).sort());
  expect(new Set(ORDER).size).toBe(ORDER.length);
});

test('a failing insert rolls the whole seed back', async () => {
  const { raw, db } = makeTestDb();
  await seedDemo(db, null);
  const before = counts(raw);
  // Same dedupe_hash as the row before it: the UNIQUE index rejects it mid-seed.
  const clash = { ...fixture.transactions!.at(-1)!, id: 990 };
  fixture.transactions!.push(clash);
  try {
    // The code and not toThrow(): the error of better-sqlite3 12 is no real Error for Jest, which then says that nothing was thrown.
    await expect(seedDemo(db, null)).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT_UNIQUE' });
  } finally {
    fixture.transactions!.pop();
  }
  expect(counts(raw)).toEqual(before);
  expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  raw.close();
});

// The bell on Today says 3 (the frames): Disney+, the energy contract and the bol.com order recorded.
test('three demo alerts are unread', () => {
  expect(fixture.alerts!.filter((a) => !a.acknowledgedAt).map((a) => a.id)).toEqual([1, 3, 4]);
});

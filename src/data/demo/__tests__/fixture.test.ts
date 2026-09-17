import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { sql } from 'drizzle-orm';
import { fixture } from '../fixture';
import { states as overlays, type DemoState } from '../states';
import { seedDemo } from '../seed';
import { schema } from '../../schema';
import type { Db } from '../../db';
import migrations from '../../migrations/migrations';

test('accounts: ABN current, ABN savings (Buffer), bunq', () => {
  expect(fixture.accounts!.map((a) => a.name)).toEqual([
    'ABN AMRO betaalrekening',
    'ABN AMRO spaarrekening',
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
  const due = fixture.commitments!.filter((c) => c.active).reduce((a, c) => a + c.amountCents, 0);
  expect(fixture.commitments!.length).toBe(14);
  expect(due).toBe(183000);
  const paid = fixture
    .transactions!.filter((t) => t.commitmentId != null && t.bookingDate! >= '2026-08-24' && t.bookingDate! < '2026-09-24')
    .reduce((a, t) => a - t.amountCents, 0);
  expect(paid).toBe(68000);
});

test('income, provisions and savings match the plan screens', () => {
  const credits = fixture.transactions!.filter((t) => t.incomeSourceId != null).reduce((a, t) => a + t.amountCents, 0);
  expect(credits).toBe(245000);
  expect(fixture.provisions!.reduce((a, p) => a + p.monthlySetAsideCents, 0)).toBe(16500);
  const buffer = fixture.goals!.find((g) => g.isBuffer)!;
  expect([buffer.targetCents, buffer.monthlyContributionCents, buffer.manualBalanceCents]).toEqual([300000, 25000, 96000]);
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
  expect([1, 2, 3, 4, 5, 6, 7].map(spent)).toEqual([31270, 9600, 4400, 3100, 4100, 9600, 2200]);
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
  expect([abn.balanceCents, abn.balanceAsOf]).toEqual([129640, '2026-09-10']);
});

test('nopayday overlay leaves only the ABN account in budget (€ 1.812,40)', () => {
  const f = overlays.nopayday(fixture);
  expect(f.settings!.find((s) => s.key === 'payday')).toBeUndefined();
  const inBudget = f.accounts!.filter((a) => a.inBudget).reduce((a, x) => a + (x.balanceCents ?? 0), 0);
  expect(inBudget).toBe(181240);
});

/*
 * Seeding proof: the same seedDemo that the app runs, against the real migration in better-sqlite3 with
 * foreign keys on. expo-sqlite has no Node build, so the only shim is the transaction wrapper (better-sqlite3
 * is synchronous and would commit before an async callback resolves).
 */
const MIGRATION: string = migrations.migrations.m0000;

function openTestDb() {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  for (const stmt of MIGRATION.split('--> statement-breakpoint')) raw.exec(stmt);
  const db = drizzle(raw, { schema });
  const shim = {
    transaction: async (cb: (tx: unknown) => Promise<void>) => {
      raw.exec('BEGIN');
      try {
        await cb(db);
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  } as unknown as Db;
  return { raw, db: shim };
}

const STATES: (DemoState | null)[] = [null, 'setup', 'payday', 'negative', 'nopayday', 'empty', 'processing', 'failed'];

test.each(STATES)('seedDemo(%s) writes the fixture without breaking a foreign key', async (state) => {
  const { raw, db } = openTestDb();
  await seedDemo(db, state);
  expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  const expected = state ? overlays[state](fixture) : fixture;
  for (const name of Object.keys(schema) as (keyof typeof schema)[]) {
    const rows = raw.prepare(`SELECT count(*) AS n FROM "${name.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())}"`).get() as { n: number };
    expect([name, rows.n]).toEqual([name, expected[name]?.length ?? 0]);
  }
  raw.close();
});

test('seedDemo is idempotent: re-seeding replaces rather than duplicates', async () => {
  const { raw, db } = openTestDb();
  await seedDemo(db, null);
  await seedDemo(db, 'negative');
  await seedDemo(db, null);
  expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  const n = raw.prepare('SELECT count(*) AS n FROM transactions').get() as { n: number };
  expect(n.n).toBe(fixture.transactions!.length);
  raw.close();
});

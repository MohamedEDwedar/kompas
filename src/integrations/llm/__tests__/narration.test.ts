import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { eq } from 'drizzle-orm';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { categoryTotals, moneyTotals } from '@/data/repos/money';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { getSetting, setSetting } from '@/data/repos/settings';
import { categories, receiptItems, receipts, subcategories } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { resolvePeriod } from '@/engine/period';
import { periodEnv } from '@/hooks/useResolvedPeriod';
import { DEMO_NOW } from '@/lib/clock';
import type { Db } from '@/data/db';
import { textOf, type ModelMessage } from '@/integrations/model';
import { countSentences, explainWhereMoneyWent, narrationFor, narrationInput, narrationPrompt } from '../narration';

// Phase 8 Task 9 (build spec §26.4, §27.7): "Waar ging het geld heen?" from the analytics JSON only; prose that
// quotes a number the input lacks, or runs past 8 sentences, is discarded.
const { db } = makeTestDb();
beforeAll(() => seedDemo(db, null));
const periodAt = async (offset = 0, on: Db = db, now = DEMO_NOW) => resolvePeriod({ kind: 'cycle', offset }, await periodEnv(on, now));

test('the input: variable spend now and before, per category with its delta, top movers — cents only, no bank fields', async () => {
  const input = await narrationInput(db, await periodAt(), 'nl');
  // This period can be compared with the one before, so the input holds that period's amount.
  const before = input.previous_variable_cents;
  if (before === undefined) throw new Error('a period that can be compared has previous_variable_cents');
  expect(input).toEqual(expect.objectContaining({ cycle_start: (await periodAt()).cycle.start, variable_cents: expect.any(Number), previous_variable_cents: expect.any(Number), delta_cents: input.variable_cents - before }));
  expect(input.categories.length).toBeGreaterThan(0);
  expect(input.categories[0]).toEqual({ category: expect.any(String), cents: expect.any(Number), previous_cents: expect.any(Number), delta_cents: expect.any(Number) });
  expect(JSON.stringify(input)).not.toMatch(/NL\d\d[A-Z]{4}|BEA|iban/i);
});

test('prose quoting only input amounts is kept; an invented amount or more than 8 sentences is not', async () => {
  const input = await narrationInput(db, await periodAt(), 'nl');
  const good = `Je variabele uitgaven waren € ${input.variable_cents / 100}.`;
  expect(await explainWhereMoneyWent(db, input, 'nl', async () => good)).toBe(good);
  expect(await explainWhereMoneyWent(db, input, 'nl', async () => 'Je gaf € 99.999 uit.')).toBeNull();
  expect(await explainWhereMoneyWent(db, input, 'nl', async () => `${good} ${'Zin. '.repeat(8)}`)).toBeNull();
  expect(await explainWhereMoneyWent(db, input, 'nl', async () => { throw new Error('not-configured'); })).toBeNull();
});

test('sentences are counted without splitting amounts', () => {
  expect(countSentences('Je gaf € 1.234,56 uit. Dat is meer! Waarom? Nee')).toBe(4);
  expect(countSentences('')).toBe(0);
});

test('narrationFor asks the model once per cycle, language and data; the answer is kept in settings', async () => {
  let calls = 0;
  const llm = async () => { calls++; return 'Een rustige periode.'; };
  expect(await narrationFor(db, await periodAt(), 'nl', llm)).toBe('Een rustige periode.');
  expect(await narrationFor(db, await periodAt(), 'nl', llm)).toBe('Een rustige periode.');
  expect(calls).toBe(1);
  await narrationFor(db, await periodAt(), 'en', llm);
  expect(calls).toBe(2);
  expect(await getSetting(db, `narration:${(await periodAt()).cycle.start}:nl`)).toEqual({ hash: expect.any(String), prose: 'Een rustige periode.' });
});

test('K13: prose the checks refuse is remembered with the data (one call, not one per sync); a model error is retried', async () => {
  let calls = 0;
  const bad = async () => { calls++; return 'Je gaf € 999.999,00 uit.'; }; // an amount that is not in the input
  expect(await narrationFor(db, await periodAt(-6), 'nl', bad)).toBeNull();
  expect(await narrationFor(db, await periodAt(-6), 'nl', bad)).toBeNull();
  expect(calls).toBe(1);
  let errs = 0;
  const down = async () => { errs++; throw new Error('offline'); };
  await narrationFor(db, await periodAt(-6), 'en', down);
  await narrationFor(db, await periodAt(-6), 'en', down);
  expect(errs).toBe(2);
});

// English first (Task 5): the kept answer belongs to the prompt it was asked with — a new prompt version, or Arabic digits
// switched to Latin (the prompt's example amount changes), asks again rather than showing the old notation.
test('narrationFor asks again when the prompt changes (the owner switches Arabic digits)', async () => {
  const { useSession } = require('@/state/session') as typeof import('@/state/session');
  let calls = 0;
  const llm = async () => { calls++; return 'فترة هادئة.'; };
  useSession.setState({ digits: 'auto' });
  await narrationFor(db, await periodAt(), 'ar', llm);
  await narrationFor(db, await periodAt(), 'ar', llm);
  expect(calls).toBe(1);
  useSession.setState({ digits: 'latn' });
  await narrationFor(db, await periodAt(), 'ar', llm);
  expect(calls).toBe(2);
  useSession.setState({ digits: 'auto' });
});

// Deferred item 3: at period close the inbox's "periode gesloten" message gets the narration's first sentence —
// asked after the sync, never during it; the totals stay the body until then, or without a model.
describe('narrateClosedCycle', () => {
  const { alerts } = require('@/data/schema') as typeof import('@/data/schema');
  const { raiseAlert } = require('@/data/repos/alerts') as typeof import('@/data/repos/alerts');
  const { narrateClosedCycle } = require('../narration') as typeof import('../narration');
  let previous: { start: string; end: string };
  beforeAll(async () => { previous = (await periodAt(-1)).cycle; });
  const payloadOf = async () => JSON.parse((await db.select().from(alerts)).find((a) => a.kind === 'cycle_summary')!.payloadJson);

  test('the first sentence goes into the cycle_summary alert, per language, once', async () => {
    await raiseAlert(db, { kind: 'cycle_summary', dedupeKey: `cycle_summary:${previous.start}`, severity: 'info', payload: { start: previous.start, end: previous.end, incomeCents: 1, spentCents: 2, savedCents: 3 }, scheduleAt: null, route: '/money/compare' }, DEMO_NOW);
    let calls = 0;
    const llm = async () => { calls++; return 'Een rustige periode. Uit eten daalde.'; };
    expect(await narrateClosedCycle(db, 'nl', DEMO_NOW, llm)).toBe(true);
    expect(await payloadOf()).toEqual(expect.objectContaining({ start: previous.start, narration_nl: 'Een rustige periode.' }));
    expect(await narrateClosedCycle(db, 'nl', DEMO_NOW, llm)).toBe(false);
    expect(calls).toBe(1);
    await narrateClosedCycle(db, 'en', DEMO_NOW, async () => 'A quiet period.');
    expect(await payloadOf()).toEqual(expect.objectContaining({ narration_nl: 'Een rustige periode.', narration_en: 'A quiet period.' }));
  });

  test('no model, or prose that fails the check: the alert keeps its totals', async () => {
    expect(await narrateClosedCycle(db, 'ar', DEMO_NOW, async () => { throw new Error('not-configured'); })).toBe(false);
    expect(await narrateClosedCycle(db, 'ar', DEMO_NOW, async () => 'أنفقت € 99.999.')).toBe(false);
    expect((await payloadOf()).narration_ar).toBeUndefined();
  });
});

test('the movers carry their category, so two "Other" rows stay apart', async () => {
  const input = await narrationInput(db, await periodAt(), 'en');
  for (const m of [...input.movers_up, ...input.movers_down]) expect(m.category).toEqual(expect.any(String));
  expect(input.movers_up.length + input.movers_down.length).toBeGreaterThan(0);
});

// Fix round 1: the summary stands under What changed's rows, so it compares the same days as they do.
describe('the same days as the rows', () => {
  // 24 Aug – 23 Sep, read on 13 Sep: compared with 24 Jul – 13 Aug. The fixture has € 90 of groceries on 20 Aug.
  async function ledger() {
    const own = makeTestDb().db;
    await seedMoney(own);
    await setSetting(own, 'payday', 24);
    let n = 0;
    const line = async (day: string, cents: number) => {
      const [r] = await own.insert(receipts).values({ source: 'photo', externalId: `n${++n}`, merchant: 'Jumbo', purchasedAt: `${day}T10:00:00.000Z`, totalCents: cents, rawJson: '{}', status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
      await own.insert(receiptItems).values({ receiptId: r.id, name: 'ding', lineTotalCents: cents, subcategoryId: 1 });
    };
    await line('2026-08-05', 100);
    await line('2026-08-20', 900); // after the compared days
    await line('2026-09-01', 300);
    return own;
  }
  const now = new Date('2026-09-13T12:00:00+02:00');

  test('an open period: totals, categories and movers stop where the rows stop', async () => {
    const own = await ledger();
    const p = await periodAt(0, own, now);
    expect(p.compare.end).toBe('2026-08-13');
    const input = await narrationInput(own, p, 'en');
    const totals = await moneyTotals(own, p);
    expect([input.variable_cents, input.previous_variable_cents, input.delta_cents]).toEqual([totals.now.outVariableCents, totals.before.outVariableCents, totals.now.outVariableCents - totals.before.outVariableCents]);
    const rows = (await categoryTotals(own, p)).filter((r) => r.kind === 'variable');
    expect(input.categories.map((c) => [c.cents, c.previous_cents, c.delta_cents])).toEqual(rows.map((r) => [r.cents, r.beforeCents, r.deltaCents]));
    expect(input.categories.find((c) => c.category === 'Groceries')).toMatchObject({ cents: 4000, previous_cents: 3000 });
    expect(input.movers_up.map((m) => m.delta_cents)).toEqual([200]);
    expect(input.movers_down).toEqual([]);
  });

  // Clarity C6, Task 12b point 2: a receipt can name a rise in a category that had no payment of its own, so the total does not hold it.
  test('a rise in a category that is not in the totals is not named', async () => {
    const own = await ledger();
    const [other] = await own.select({ id: subcategories.id }).from(subcategories).innerJoin(categories, eq(categories.id, subcategories.categoryId)).where(eq(categories.key, 'vervoer'));
    const [r] = await own.insert(receipts).values({ source: 'photo', externalId: 'n9', merchant: 'Shell', purchasedAt: '2026-09-02T10:00:00.000Z', totalCents: 5000, rawJson: '{}', status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
    await own.insert(receiptItems).values({ receiptId: r.id, name: 'ding', lineTotalCents: 5000, subcategoryId: other.id });
    const input = await narrationInput(own, await periodAt(0, own, now), 'en');
    expect(input.categories.map((c) => c.category)).not.toContain('Transport');
    expect(input.movers_up.map((m) => [m.category, m.delta_cents])).toEqual([['Groceries', 200]]);
  });

  test('a closed period keeps whole periods', async () => {
    const own = await ledger();
    const p = await periodAt(0, own, new Date('2026-09-25T12:00:00+02:00'));
    const closed = await periodAt(-1, own, new Date('2026-09-25T12:00:00+02:00'));
    expect([p.cycle.start, closed.open]).toEqual(['2026-09-24', false]);
    const input = await narrationInput(own, closed, 'en');
    // 24 Aug – 23 Sep against all of 24 Jul – 23 Aug, the € 90 of 20 Aug included.
    expect(input.categories.find((c) => c.category === 'Groceries')).toMatchObject({ cents: 4000, previous_cents: 12000 });
  });

  test('nothing to compare with: no previous amounts and no movers', async () => {
    const own = makeTestDb().db;
    await seedTaxonomy(own);
    const [{ id: cat }] = await own.select({ id: categories.id }).from(categories).where(eq(categories.key, 'boodschappen'));
    await setSetting(own, 'payday', 24);
    const account = await upsertAccount(own, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
    await insertTransactions(own, [{ accountId: account, bookingDate: '2026-09-02', amountCents: -500, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:x', categoryId: cat, source: 'camt', dedupeHash: 'x1', needsReview: 0, createdAt: 't' }]);
    const p = await periodAt(0, own, now);
    expect(p.compares).toBe(false);
    const input = await narrationInput(own, p, 'en');
    expect(input).toEqual({ cycle_start: '2026-08-24', cycle_end: '2026-09-23', variable_cents: 500, categories: [{ category: 'Groceries', cents: 500 }], movers_up: [], movers_down: [] });
  });

  test('the prompt says which days are compared', async () => {
    const own = await ledger();
    const seen: string[] = [];
    const llm = async (m: unknown[]) => { seen.push(JSON.stringify(m[0])); return 'A quiet period.'; };
    await narrationFor(own, await periodAt(0, own, now), 'en', llm);
    await narrationFor(own, await periodAt(-1, own, new Date('2026-09-25T12:00:00+02:00')), 'en', llm);
    expect(seen[0]).toContain('compared with the same days last period');
    expect(seen[1]).toContain('compared with the previous one');
    expect(narrationPrompt('en', 'latn', 'none')).toContain('Nothing can be compared');
  });

  const sentTo = (into: string[]) => async (m: ModelMessage[]) => { into.push(...m.map(textOf)); return 'Your variable spending was €120.00.'; };
  test('the "Period closed" alert asks about the closed period, whole, against the whole one before it', async () => {
    const own = await ledger();
    const at = new Date('2026-09-25T12:00:00+02:00');
    const { raiseAlert } = require('@/data/repos/alerts') as typeof import('@/data/repos/alerts');
    const { narrateClosedCycle } = require('../narration') as typeof import('../narration');
    await raiseAlert(own, { kind: 'cycle_summary', dedupeKey: 'cycle_summary:2026-08-24', severity: 'info', payload: { start: '2026-08-24', end: '2026-09-23' }, scheduleAt: null, route: '/money/changed?period=2026-08-24' }, at);
    const sent: string[] = [];
    expect(await narrateClosedCycle(own, 'en', at, async (m) => { await sentTo(sent)(m); return 'A quiet period.'; })).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toContain('compared with the previous one');
    expect(JSON.parse(sent[1])).toMatchObject({
      cycle_start: '2026-08-24', cycle_end: '2026-09-23', compared_with: 'the previous period', variable_cents: 7000, previous_variable_cents: 12000, delta_cents: -5000,
      categories: [{ category: 'Groceries', cents: 4000, previous_cents: 12000, delta_cents: -8000 }, { category: 'Eating out', cents: 3000, previous_cents: 0, delta_cents: 3000 }],
    });
  });

  test('narrationFor with nothing to compare: the model is told so and gets no earlier amount', async () => {
    const own = await ledger();
    const p = await periodAt(-1, own, now); // 24 Jul - 23 Aug, the history's first period
    expect(p.compares).toBe(false);
    const sent: string[] = [];
    expect(await narrationFor(own, p, 'en', sentTo(sent))).toBe('Your variable spending was €120.00.');
    expect(sent[0]).toContain('Nothing can be compared');
    expect(JSON.parse(sent[1])).toEqual({ cycle_start: '2026-07-24', cycle_end: '2026-08-23', variable_cents: 12000, categories: [{ category: 'Groceries', cents: 12000 }], movers_up: [], movers_down: [] });
  });

  // Stored before this prompt version: the key was the prompt's text and the data alone.
  test('a summary stored by an earlier version is asked again', async () => {
    const own = await ledger();
    const p = await periodAt(-1, own, now);
    const hashOf = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
    const old = hashOf(narrationPrompt('en') + JSON.stringify(await narrationInput(own, p, 'en')));
    await setSetting(own, `narration:${p.cycle.start}:en`, { hash: old, prose: 'Old.' });
    expect(await narrationFor(own, p, 'en', async () => 'New.')).toBe('New.');
  });
});

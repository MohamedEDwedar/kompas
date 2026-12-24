import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { getSetting } from '@/data/repos/settings';
import { cycleFor } from '@/engine/cycle';
import { DEMO_NOW } from '@/lib/clock';
import { addDays } from '@/lib/dateMath';
import { countSentences, explainWhereMoneyWent, narrationFor, narrationInput } from '../narration';

// Phase 8 Task 9 (build spec §26.4, §27.7): "Waar ging het geld heen?" from the analytics JSON only; prose that
// quotes a number the input lacks, or runs past 8 sentences, is discarded.
const { db } = makeTestDb();
beforeAll(() => seedDemo(db, null));
const cycle = cycleFor(24, DEMO_NOW);
const previous = cycleFor(24, new Date(`${addDays(cycle.start, -1)}T12:00:00Z`));

test('the input: variable spend now and before, per category with its delta, top movers — cents only, no bank fields', async () => {
  const input = await narrationInput(db, cycle, previous);
  expect(input).toEqual(expect.objectContaining({ cycle_start: cycle.start, variable_cents: expect.any(Number), previous_variable_cents: expect.any(Number), delta_cents: input.variable_cents - input.previous_variable_cents }));
  expect(input.categories.length).toBeGreaterThan(0);
  expect(input.categories[0]).toEqual({ category: expect.any(String), cents: expect.any(Number), previous_cents: expect.any(Number), delta_cents: expect.any(Number) });
  expect(JSON.stringify(input)).not.toMatch(/NL\d\d[A-Z]{4}|BEA|iban/i);
});

test('prose quoting only input amounts is kept; an invented amount or more than 8 sentences is not', async () => {
  const input = await narrationInput(db, cycle, previous);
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
  expect(await narrationFor(db, cycle, previous, 'nl', llm)).toBe('Een rustige periode.');
  expect(await narrationFor(db, cycle, previous, 'nl', llm)).toBe('Een rustige periode.');
  expect(calls).toBe(1);
  await narrationFor(db, cycle, previous, 'en', llm);
  expect(calls).toBe(2);
  expect(await getSetting(db, `narration:${cycle.start}:nl`)).toEqual({ hash: expect.any(String), prose: 'Een rustige periode.' });
});

const old = cycleFor(24, new Date('2025-03-01T12:00:00Z'));
const oldPrev = cycleFor(24, new Date(`${addDays(old.start, -1)}T12:00:00Z`));
test('K13: prose the checks refuse is remembered with the data (one call, not one per sync); a model error is retried', async () => {
  let calls = 0;
  const bad = async () => { calls++; return 'Je gaf € 999.999,00 uit.'; }; // an amount that is not in the input
  expect(await narrationFor(db, old, oldPrev, 'nl', bad)).toBeNull();
  expect(await narrationFor(db, old, oldPrev, 'nl', bad)).toBeNull();
  expect(calls).toBe(1);
  let errs = 0;
  const down = async () => { errs++; throw new Error('offline'); };
  await narrationFor(db, old, oldPrev, 'en', down);
  await narrationFor(db, old, oldPrev, 'en', down);
  expect(errs).toBe(2);
});

// English first (Task 5): the kept answer belongs to the prompt it was asked with — a new prompt version, or Arabic digits
// switched to Latin (the prompt's example amount changes), asks again rather than showing the old notation.
test('narrationFor asks again when the prompt changes (the owner switches Arabic digits)', async () => {
  const { useSession } = require('@/state/session') as typeof import('@/state/session');
  let calls = 0;
  const llm = async () => { calls++; return 'فترة هادئة.'; };
  useSession.setState({ digits: 'auto' });
  await narrationFor(db, cycle, previous, 'ar', llm);
  await narrationFor(db, cycle, previous, 'ar', llm);
  expect(calls).toBe(1);
  useSession.setState({ digits: 'latn' });
  await narrationFor(db, cycle, previous, 'ar', llm);
  expect(calls).toBe(2);
  useSession.setState({ digits: 'auto' });
});

// Deferred item 3: at period close the inbox's "periode gesloten" message gets the narration's first sentence —
// asked after the sync, never during it; the totals stay the body until then, or without a model.
describe('narrateClosedCycle', () => {
  const { alerts } = require('@/data/schema') as typeof import('@/data/schema');
  const { raiseAlert } = require('@/data/repos/alerts') as typeof import('@/data/repos/alerts');
  const { narrateClosedCycle } = require('../narration') as typeof import('../narration');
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
  const input = await narrationInput(db, cycle, previous, 'en');
  for (const m of [...input.movers_up, ...input.movers_down]) expect(m.category).toEqual(expect.any(String));
  expect(input.movers_up.length + input.movers_down.length).toBeGreaterThan(0);
});

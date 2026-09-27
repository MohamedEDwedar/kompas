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

import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting } from '@/data/repos/settings';
import { llmCalls } from '@/data/schema';
import type { PlanProposal } from '@/engine/plan';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { explainPlan, proposalTemplate } from '../explainPlan';
import { explainWhereMoneyWent, type NarrationInput } from '../narration';
import { LANGUAGE_OPTIONS } from '../guardQuestions';

// M8 (Jev everywhere, spec §3): a tone guard on AI-written text. A yes/no "does it give advice, guess causes or judge
// the owner?" and a language Choice; ≥ 0.50 on either (stricter on purpose) → the template instead. No key, or Jev
// failing: the prose as today.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : null) }));
beforeEach(() => { mockKey = 'ts-key'; });

const explanation: PlanProposal['explanation'] = { gapCents: 4600, keptAtMedian: ['boodschappen'], cut: [{ key: 'uiteten', deltaCents: -1400 }, { key: 'kleding', deltaCents: -1600 }], remainingGapCents: 0, bufferOnTrack: true };
const labels = { boodschappen: 'Groceries', uiteten: 'Eating out', kleding: 'Clothing' };
const ADVICE = 'Your medians are € 46 above your room. You should spend less on coffee.';
const FACTUAL = 'Your medians are € 46 above your room. Eating out goes down by € 14 and clothing by € 16.';
const guard = (advice: number, lang: string, langConfidence = 0.95): Pick => (id) => (id === 'advice' ? { yes: advice } : id === 'language' ? { choice: lang, confidence: langConfidence } : undefined);
const fresh = () => makeTestDb().db;

test('Review Focus 5: "you should spend less on coffee" is replaced by the template', async () => {
  const db = fresh();
  const sent: any[] = [];
  expect(await explainPlan(db, explanation, labels, 'en', async () => ADVICE, { classifierFetch: classifierFetch(guard(0.93, 'en'), sent) })).toBe(proposalTemplate(explanation, 'en'));
  // The state is the text alone.
  expect(sent[0].state).toEqual({ text: ADVICE });
  expect(Object.keys(sent[0].questions.language.options)).toEqual([...LANGUAGE_OPTIONS]);
  expect((await db.select().from(llmCalls)).map((c) => [c.task, c.promptVersion])).toEqual([['toneGuard', 'toneGuard.jev@v1']]);
  expect(CLASSIFIER_TASKS).toContain('toneGuard');
});

test('a factual sentence passes', async () => {
  expect(await explainPlan(fresh(), explanation, labels, 'en', async () => FACTUAL, { classifierFetch: classifierFetch(guard(0.08, 'en'), []) })).toBe(FACTUAL);
});

test('an answer in the wrong language gives the template', async () => {
  const dutch = 'Je medianen liggen € 46 boven je ruimte.';
  expect(await explainPlan(fresh(), explanation, labels, 'en', async () => dutch, { classifierFetch: classifierFetch(guard(0.05, 'nl'), []) })).toBe(proposalTemplate(explanation, 'en'));
});

test.each([
  [0.49, true],
  [0.5, false],
  [0.8, false],
] as const)('advice band %s: prose kept %s', async (advice, kept) => {
  const out = await explainPlan(fresh(), explanation, labels, 'en', async () => FACTUAL, { classifierFetch: classifierFetch(guard(advice, 'en'), []) });
  expect(out === FACTUAL).toBe(kept);
});

test.each([
  [0.49, true],
  [0.5, false],
] as const)('another language at %s: prose kept %s', async (confidence, kept) => {
  const out = await explainPlan(fresh(), explanation, labels, 'en', async () => FACTUAL, { classifierFetch: classifierFetch(guard(0.05, 'ar', confidence), []) });
  expect(out === FACTUAL).toBe(kept);
});

test('the narration is guarded too: advice → no prose (the screen keeps its table)', async () => {
  const input: NarrationInput = { cycle_start: '2026-08-24', cycle_end: '2026-09-23', variable_cents: 120000, previous_variable_cents: 100000, delta_cents: 20000, categories: [], movers_up: [], movers_down: [] };
  const prose = 'Je variabele uitgaven waren € 1200. Probeer minder uit eten te gaan.';
  expect(await explainWhereMoneyWent(fresh(), input, 'nl', async () => prose, { classifierFetch: classifierFetch(guard(0.9, 'nl'), []) })).toBeNull();
  expect(await explainWhereMoneyWent(fresh(), input, 'nl', async () => 'Je variabele uitgaven waren € 1200.', { classifierFetch: classifierFetch(guard(0.1, 'nl'), []) })).toBe('Je variabele uitgaven waren € 1200.');
});

describe('without Jev: the prose as today', () => {
  const never = (async () => { throw new Error('Jev must not be called'); }) as unknown as typeof fetch;
  test('no key: advice is not caught, nothing is sent', async () => {
    mockKey = null;
    const db = fresh();
    expect(await explainPlan(db, explanation, labels, 'en', async () => ADVICE, { classifierFetch: never })).toBe(ADVICE);
    expect(await db.select().from(llmCalls)).toEqual([]);
  });

  test.each(['network', 401] as const)('Jev %s: the prose as today', async (failure) => {
    const db = fresh();
    const f = failingClassifierFetch(failure === 'network' ? 'network' : 'auth');
    expect(await explainPlan(db, explanation, labels, 'en', async () => FACTUAL, { classifierFetch: f })).toBe(FACTUAL);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });
});

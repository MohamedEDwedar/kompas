import { buildBatch, classifierLimits, estimateTokens, questionTokens, type Batch, type BatchItem, type Question, type Answer } from '@/integrations/classifier';
import { runEval, type EvalCase, type EvalSet, type RecordedResponse } from '../run';
import h1 from '../../../../../tests/fixtures/jev/h1-recurring.set.json';
import h1Answers from '../../../../../tests/fixtures/jev/h1-recurring.answers.json';
import h2 from '../../../../../tests/fixtures/jev/h2-invoice.set.json';
import h2Answers from '../../../../../tests/fixtures/jev/h2-invoice.answers.json';
import h3 from '../../../../../tests/fixtures/jev/h3-products.set.json';
import h3Answers from '../../../../../tests/fixtures/jev/h3-products.answers.json';
import m1 from '../../../../../tests/fixtures/jev/m1-order-match.set.json';
import m1Answers from '../../../../../tests/fixtures/jev/m1-order-match.answers.json';
import m3 from '../../../../../tests/fixtures/jev/m3-payment-method.set.json';
import m3Answers from '../../../../../tests/fixtures/jev/m3-payment-method.answers.json';

// Task 1 (Jev everywhere, spec §4): the shared fan-out builder with the provider's state cap, and the eval harness that
// reports accuracy per confidence band on recorded answers.

const noteQuestion = (path: string): Record<string, Question> => ({ [path]: { kind: 'yesno', prompt: `Is \`${path}\` a note?` } });
const item = (text: string): BatchItem => ({ state: { text }, questions: noteQuestion });
const pathOf = (_: BatchItem, i: number) => `c${i}`;
const longestOf = (r: Batch) => Math.max(...Object.values(r.questions).map(questionTokens));

describe('buildBatch', () => {
  test('the default cap is the provider’s: 32k tokens for the state plus the longest question (Jev)', () => {
    expect(classifierLimits().maxStateTokens).toBe(32_000);
  });

  test('splits at the cap: every request stays under it, every item lands once, in order', () => {
    const items = Array.from({ length: 30 }, (_, i) => item(`regel ${i} ${'x'.repeat(300)}`));
    const cap = 1000;
    const reqs = buildBatch(items, pathOf, cap);
    expect(reqs.length).toBeGreaterThan(1);
    for (const r of reqs) expect(estimateTokens(r.state) + longestOf(r)).toBeLessThanOrEqual(cap);
    const paths = reqs.flatMap((r) => Object.keys(r.state as object));
    expect(paths).toEqual(items.map((_, i) => `c${i}`));
    expect(reqs.flatMap((r) => Object.keys(r.questions))).toEqual(paths);
    // Under the cap nothing splits.
    expect(buildBatch(items, pathOf)).toHaveLength(1);
  });

  test('the paths are stable: an item keeps its path and question ids whatever the cap or batch it lands in', () => {
    const items = Array.from({ length: 12 }, (_, i) => item(`regel ${i} ${'y'.repeat(200)}`));
    const flat = (reqs: Batch[]) => Object.assign({}, ...reqs.map((r) => ({ ...(r.state as object) })));
    const qs = (reqs: Batch[]) => Object.assign({}, ...reqs.map((r) => r.questions));
    const one = buildBatch(items, pathOf);
    const many = buildBatch(items, pathOf, 600);
    expect(many.length).toBeGreaterThan(1);
    expect(flat(many)).toEqual(flat(one));
    expect(qs(many)).toEqual(qs(one));
    // Each question points at its own item's path.
    for (const [id, q] of Object.entries(qs(many))) expect((q as Question).prompt).toContain(`\`${id}\``);
    // The same input gives the same requests.
    expect(buildBatch(items, pathOf, 600)).toEqual(many);
  });

  test('shared state rides in every request and counts against the cap', () => {
    const items = Array.from({ length: 6 }, (_, i) => item(`regel ${i} ${'z'.repeat(200)}`));
    const reqs = buildBatch(items, pathOf, 400, { shared: { store: 'Lidl' } });
    expect(reqs.length).toBeGreaterThan(1);
    for (const r of reqs) {
      expect((r.state as Record<string, unknown>).store).toBe('Lidl');
      expect(estimateTokens(r.state) + longestOf(r)).toBeLessThanOrEqual(400);
    }
  });

  test('an item larger than the cap on its own goes alone (the provider refuses it, the caller falls back)', () => {
    const reqs = buildBatch([item('a'), item('b'.repeat(5000)), item('c')], pathOf, 500);
    expect(reqs.map((r) => Object.keys(r.state as object))).toEqual([['c0'], ['c1'], ['c2']]);
  });

  test('a path used twice, or one that collides with the shared state, is refused', () => {
    expect(() => buildBatch([item('a'), item('b')], () => 'same')).toThrow(/path/);
    expect(() => buildBatch([item('a')], () => 'store', classifierLimits().maxStateTokens, { shared: { store: 'Lidl' } })).toThrow(/path/);
  });

  test('maxQuestions caps the fan-out per request', () => {
    const reqs = buildBatch(Array.from({ length: 5 }, (_, i) => item(String(i))), pathOf, classifierLimits().maxStateTokens, { maxQuestions: 2 });
    expect(reqs.map((r) => Object.keys(r.questions).length)).toEqual([2, 2, 1]);
  });
});

// A plain question per case over the set's (or the case's) options; the areas' own question files replace it.
const plain = (c: EvalCase, path: string): Question =>
  typeof c.expected === 'boolean'
    ? { kind: 'yesno', prompt: `Is \`${path}\` a match?` }
    : { kind: 'choice', prompt: `Which option fits \`${path}\`?`, options: Object.fromEntries((c.options ?? []).map((o) => [o, null])) };
const withOptions = (set: { options?: string[]; cases: EvalCase[] } & Omit<EvalSet, 'cases'>): EvalSet => ({ ...set, cases: set.cases.map((c) => ({ ...c, options: c.options ?? set.options })) });
/** A live asker answering every question with the same neutral answer. */
const askingAll = (a: Answer) => async (req: Batch) => Object.fromEntries(Object.keys(req.questions).map((id) => [id, a]));
const choiceAt = (confidence: number, choice = 'a'): Answer => ({ kind: 'choice', choice, confidence, probabilities: { [choice]: confidence } });

describe('runEval', () => {
  test('reports per-band accuracy on the recorded H1 answers', async () => {
    const r = await runEval(withOptions(h1 as any), plain, h1Answers as RecordedResponse);
    expect(r.perBand.act).toEqual({ n: 14, correct: 13, accuracy: 13 / 14 });
    expect(r.perBand.ask).toEqual({ n: 3, correct: 2, accuracy: 2 / 3 });
    expect(r.perBand.ignore).toEqual({ n: 2, correct: 1, accuracy: 0.5 });
    expect(r.model).toBe('jev-1.13.0');
    // The wrong ones are listed for tuning.
    expect(r.cases.filter((c) => !c.correct).map((c) => [c.id, c.band, c.predicted])).toEqual([
      ['c10', 'ask', 'subscription'],
      ['c16', 'ignore', 'other'],
      ['c18', 'act', 'regular_shopping'],
    ]);
  });

  test("a yes/no predicts yes from 0.50 up; its band is the answer's own yes value (M1)", async () => {
    const r = await runEval(m1 as unknown as EvalSet, plain, m1Answers as RecordedResponse);
    expect(r.perBand).toEqual({
      act: { n: 4, correct: 4, accuracy: 1 },
      ask: { n: 2, correct: 1, accuracy: 0.5 },
      ignore: { n: 2, correct: 2, accuracy: 1 },
    });
  });

  test.each([
    [0.8, 'act'],
    [0.79, 'ask'],
    [0.5, 'ask'],
    [0.49, 'ignore'],
  ] as const)('band edge: confidence %s → %s', async (confidence, band) => {
    const set: EvalSet = { name: 'edge', cases: [{ id: 'c0', state: 'x', expected: 'a', options: ['a', 'b'] }] };
    const r = await runEval(set, plain, askingAll(choiceAt(confidence)));
    expect(r.perBand[band]).toEqual({ n: 1, correct: 1, accuracy: 1 });
  });

  test('an empty band reports accuracy null; bands can be set per question file, and a set is judged by its task’s bands', async () => {
    const set: EvalSet = { name: 'one', cases: [{ id: 'c0', state: 'x', expected: 'a', options: ['a', 'b'] }] };
    expect((await runEval(set, plain, askingAll(choiceAt(0.7)))).perBand.act).toEqual({ n: 0, correct: 0, accuracy: null });
    expect((await runEval(set, plain, askingAll(choiceAt(0.7)), { bands: { act: 0.65, ask: 0.5 } })).perBand.act).toEqual({ n: 1, correct: 1, accuracy: 1 });
    // toneGuard acts from 0.50 (config/classifier.json).
    expect((await runEval({ ...set, task: 'toneGuard' }, plain, askingAll(choiceAt(0.6)))).perBand.act).toEqual({ n: 1, correct: 1, accuracy: 1 });
  });

  test.each([
    ['h1', h1, h1Answers],
    ['h2', h2, h2Answers],
    ['h3', h3, h3Answers],
    ['m1', m1, m1Answers],
    ['m3', m3, m3Answers],
  ] as const)('the recorded %s answers cover every case with a valid answer', async (_n, set, answers) => {
    const r = await runEval(withOptions(set as any), plain, answers as RecordedResponse);
    const total = r.perBand.act.n + r.perBand.ask.n + r.perBand.ignore.n;
    expect(total).toBe(set.cases.length);
  });

  test('a live run asks through the batch builder: one request per batch, the case ids as paths', async () => {
    const seen: Batch[] = [];
    const ask = async (req: Batch) => {
      seen.push(req);
      return askingAll(choiceAt(0.9))(req);
    };
    const set: EvalSet = { name: 'live', cases: [{ id: 'x1', state: { t: 'een' }, expected: 'a', options: ['a', 'b'] }, { id: 'x2', state: { t: 'twee' }, expected: 'b', options: ['a', 'b'] }] };
    const r = await runEval(set, plain, ask);
    expect(seen).toHaveLength(1);
    expect(seen[0].state).toEqual({ x1: { t: 'een' }, x2: { t: 'twee' } });
    expect(r.perBand.act).toEqual({ n: 2, correct: 1, accuracy: 0.5 });
  });

  test('a missing or mistyped recorded answer fails the run', async () => {
    const set: EvalSet = { name: 'gap', cases: [{ id: 'c0', state: 'x', expected: 'a', options: ['a'] }, { id: 'c1', state: 'y', expected: true }] };
    const choice = { type: 'choice', choice: 'a', confidence: 0.9, probabilities: {} };
    await expect(runEval(set, plain, { answers: { c0: choice } })).rejects.toThrow(/c1/);
    await expect(runEval(set, plain, { answers: { c0: choice, c1: choice } })).rejects.toThrow(/c1/);
    await expect(runEval(set, plain, { answers: { c0: { ...choice, choice: 'z' }, c1: choice } })).rejects.toThrow(/c0/);
    await expect(runEval(set, plain, askingAll(choiceAt(0.9)))).rejects.toThrow(/c1/);
  });
});

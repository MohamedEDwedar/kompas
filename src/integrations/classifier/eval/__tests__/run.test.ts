import { buildBatch, classifierLimits, estimateTokens, questionTokens, type Batch, type BatchItem, type Question, type Answer } from '@/integrations/classifier';
import { actAt, runEval, type EvalCase, type EvalSet } from '../run';
import { AREAS, areaById } from '../areas';
import { recordArea } from '../record';
import { activeProvider } from '../../registry';
import { equivalenceQuestion } from '@/services/shopping/shoppingQuestions';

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
/** A live asker answering every question with the same neutral answer. */
const askingAll = (a: Answer) => async (req: Batch) => Object.fromEntries(Object.keys(req.questions).map((id) => [id, a]));
const choiceAt = (confidence: number, choice = 'a'): Answer => ({ kind: 'choice', choice, confidence, probabilities: { [choice]: confidence } });

describe('runEval', () => {
  test('reports per-band accuracy on recorded answers, the answering model and the wrong ones (M1, live Jev)', async () => {
    const { set, question, answers } = areaById('orderMatch');
    const r = await runEval(set, question, answers);
    // orderMatch acts from 0.90 (config/classifier.json, calibrated in Task 9).
    expect(r.perBand.act).toEqual({ n: 14, correct: 13, accuracy: 13 / 14 });
    expect(r.model).toBe('jev-1.13.0');
    expect(r.cases.filter((c) => !c.correct).map((c) => [c.id, c.band, c.predicted])).toEqual([
      ['c4', 'act', true],
      ['c7', 'ask', true],
    ]);
    // At the default 0.80 the act band was 14 of 16: under the 90 % rule.
    expect(actAt(r, 0.8)).toEqual({ n: 16, correct: 14, accuracy: 14 / 16 });
  });

  test("a yes/no predicts yes from 0.50 up; its band is the answer's own yes value", async () => {
    const set: EvalSet = { name: 'yn', cases: ['c0', 'c1', 'c2', 'c3'].map((id, i) => ({ id, state: id, expected: i % 2 === 0 })) };
    const yes: Record<string, number> = { c0: 0.9, c1: 0.6, c2: 0.55, c3: 0.1 };
    const ask = async (req: Batch) => Object.fromEntries(Object.keys(req.questions).map((id) => [id, { kind: 'yesno', yes: yes[id], confidence: Math.abs(2 * yes[id] - 1) } as Answer]));
    const r = await runEval(set, plain, ask);
    expect(r.perBand).toEqual({
      act: { n: 1, correct: 1, accuracy: 1 },
      ask: { n: 2, correct: 1, accuracy: 0.5 },
      ignore: { n: 1, correct: 1, accuracy: 1 },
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

  // Task 9: every area's labelled set with the answers recorded live from Jev (tools/jev-eval.ts --record).
  // An area without recorded answers yet (l1, e1: Task 18, recorded on the phone) is skipped, not failed.
  test.each(AREAS.filter((a) => Object.keys(a.answers.answers).length).map((a) => [a.id, a] as const))('%s: the recorded answers cover every case, and the act band is at least 90 %% right at the task’s bands', async (_id, area) => {
    expect(area.set.cases.length).toBeGreaterThanOrEqual(29);
    const r = await runEval(area.set, area.question, area.answers);
    expect(r.perBand.act.n + r.perBand.ask.n + r.perBand.ignore.n).toBe(area.set.cases.length);
    expect(r.model).toBe('jev-1.13.0');
    expect(r.perBand.act.n).toBeGreaterThanOrEqual(10);
    expect(r.perBand.act.accuracy).toBeGreaterThanOrEqual(0.9);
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

describe('shopping areas (Task 18)', () => {
  test('l1 and e1 are registered with their own question builders and about 30 / 40 labelled cases', () => {
    const l1 = areaById('l1');
    const e1 = areaById('e1');
    expect(l1.set.task).toBe('listWord');
    expect(l1.set.cases.length).toBeGreaterThanOrEqual(30);
    expect(l1.set.cases.some((c) => c.expected === 'none')).toBe(true);
    for (const c of l1.set.cases) {
      const q = l1.question(c, c.id);
      expect(q.kind).toBe('choice');
      // The label is one of the question's own options.
      expect(Object.keys((q as { options: object }).options)).toContain(c.expected);
    }
    expect(e1.set.task).toBe('productEquivalence');
    expect(e1.set.cases.length).toBeGreaterThanOrEqual(40);
    expect(e1.set.cases.every((c) => typeof c.expected === 'boolean')).toBe(true);
    expect(e1.set.cases.some((c) => c.expected) && e1.set.cases.some((c) => !c.expected)).toBe(true);
    expect(e1.question(e1.set.cases[0], 'c0').kind).toBe('yesno');
  });

  test('recordArea asks every case once, in the call site’s batching, and returns the answers in the provider’s shape', async () => {
    const seen: Batch[] = [];
    const classify = async (req: Batch) => {
      seen.push(req);
      return Object.fromEntries(Object.entries(req.questions).map(([id, q]) => [id, q.kind === 'yesno' ? ({ kind: 'yesno', yes: 0.9, confidence: 0.8 } as Answer) : choiceAt(0.9, Object.keys((q as { options: object }).options)[0])]));
    };
    // l1: one request per word, its state at its path.
    const l1 = areaById('l1');
    const got = await recordArea(l1, classify);
    expect(seen).toHaveLength(l1.set.cases.length);
    expect(seen.every((r) => Object.keys(r.questions).length === 1)).toBe(true);
    expect(seen[3].state).toEqual({ c3: l1.set.cases[3].state });
    expect(got.flatMap((r) => Object.keys(r.answers))).toEqual(l1.set.cases.map((c) => c.id));
    // The recording decodes and is judged like a live reply.
    const merged = { provider: got[0].provider, model: 'fake', answers: Object.assign({}, ...got.map((r) => r.answers)) };
    expect((await runEval(l1.set, l1.question, merged)).cases).toHaveLength(l1.set.cases.length);
    // e1: batched together (it fits one request); the recording decodes back to the answer given.
    seen.length = 0;
    const e1 = areaById('e1');
    const got1 = await recordArea(e1, classify);
    expect(seen.flatMap((r) => Object.keys(r.questions))).toEqual(e1.set.cases.map((c) => c.id));
    expect(activeProvider().decode({ c0: equivalenceQuestion('c0') }, { answers: got1[0].answers }).answers.c0).toEqual({ kind: 'yesno', yes: 0.9, confidence: 0.8 });
    // A perCase area (triage: state at the root, one request each).
    seen.length = 0;
    const perCase = areaById('triage');
    await recordArea(perCase, async (req) => {
      seen.push(req);
      return askingAll({ kind: 'yesno', yes: 0.5, confidence: 0 })(req);
    });
    expect(seen).toHaveLength(perCase.set.cases.length);
    expect(seen[0].state).toEqual(perCase.set.cases[0].state);
  });
});

import fixture from '../../../tests/fixtures/plan/inputs.json';
import { proposePlan, simulatePlan, type PlanInputs } from '../plan';
import { DISCRETIONARY, PROTECTED } from '../categorySets';

// Phase 8 Task 6 (phone spec §11.7 and §11.9): the plan generator closes the gap between the medians and what
// the income leaves, from the discretionary categories first; what-if recomputes with the owner's changes.
const inputs = fixture as PlanInputs;
const by = (p: ReturnType<typeof proposePlan>) => Object.fromEntries(p.rows.map((r) => [r.key, r.proposedCents]));
const rowOf = (p: ReturnType<typeof proposePlan>, key: string) => p.rows.find((r) => r.key === key)!;

test('the discretionary and protected sets are the spec\'s', () => {
  expect([...DISCRETIONARY].sort()).toEqual(['bezorgd', 'elektronica', 'hobby', 'kleding', 'koffie', 'overig', 'uiteten', 'vermaak']);
  expect([...PROTECTED].sort()).toEqual(['gezondheid', 'ov', 'parkeren', 'vervoer']);
});

test('no gap: every category is proposed at its median', () => {
  const p = proposePlan({ ...inputs, incomeCents: 400000 });
  expect(p.gapCents).toBeLessThanOrEqual(0);
  expect(p.rows.map((r) => [r.key, r.proposedCents, r.reason])).toEqual(inputs.categories.map((c) => [c.key, c.medianCents, 'baseline']));
  expect(p.explanation).toEqual(expect.objectContaining({ cut: [], remainingGapCents: 0, bufferOnTrack: true }));
});

test('a gap is cut from the discretionary categories in proportion to their medians, in whole euros', () => {
  const p = proposePlan(inputs);
  // medians 100100 + fixed 183000 + provisions 16500 + savings 25000 − income 320000
  expect(p.gapCents).toBe(4600);
  expect(by(p)).toEqual({ boodschappen: 54000, uiteten: 9600, bezorgd: 5000, koffie: 3300, vervoer: 9500, kleding: 10400, overig: 3400 });
  expect(rowOf(p, 'uiteten')).toEqual({ key: 'uiteten', currentCents: 9000, proposedCents: 9600, deltaCents: 600, reason: 'discretionary_cut' });
  expect(rowOf(p, 'vervoer').reason).toBe('protected');
  expect(p.totals).toEqual({ currentCents: 102000, proposedCents: 95200, deltaCents: -6800 });
  expect(p.explanation).toEqual({ gapCents: 4600, keptAtMedian: ['boodschappen'], cut: [{ key: 'uiteten', deltaCents: -1400 }, { key: 'bezorgd', deltaCents: -800 }, { key: 'koffie', deltaCents: -500 }, { key: 'kleding', deltaCents: -1600 }, { key: 'overig', deltaCents: -600 }], remainingGapCents: 0, bufferOnTrack: true });
});

test('a cut never goes below 80 % of the Nibud reference', () => {
  const p = proposePlan({ ...inputs, incomeCents: 250000, categories: inputs.categories.map((c) => (c.key === 'uiteten' ? { ...c, referenceCents: 10000 } : c)) });
  expect(rowOf(p, 'uiteten').proposedCents).toBe(8000);
});

test('a big gap: discretionary at most 30 % each, then groceries at most 15 % and only the snack share; protected untouched', () => {
  const p = proposePlan({ ...inputs, incomeCents: 250000 });
  expect(p.gapCents).toBe(74600);
  expect(by(p)).toEqual({ boodschappen: 46900, uiteten: 7700, bezorgd: 4100, koffie: 2700, vervoer: 9500, kleding: 8400, overig: 2800 });
  expect(rowOf(p, 'boodschappen').reason).toBe('grocery_cut');
  expect(p.explanation.remainingGapCents).toBe(74600 - 10900 - 7100);
  expect(p.explanation.bufferOnTrack).toBe(false);
});

test('groceries without a known snack share are not cut', () => {
  const p = proposePlan({ ...inputs, incomeCents: 250000, categories: inputs.categories.map((c) => (c.key === 'boodschappen' ? { ...c, snackShareCents: undefined } : c)) });
  expect(rowOf(p, 'boodschappen')).toEqual(expect.objectContaining({ proposedCents: 54000, reason: 'baseline' }));
});

test('a category without a median keeps its limit as the baseline', () => {
  const p = proposePlan({ ...inputs, incomeCents: 400000, categories: [...inputs.categories, { key: 'cadeaus', limitCents: 3000, medianCents: null, referenceCents: null }] });
  expect(rowOf(p, 'cadeaus').proposedCents).toBe(3000);
});

test('simulate: free money and per day after changes, removals and another savings amount', () => {
  const base = simulatePlan(inputs, [], []);
  // 320000 − 183000 − 16500 − 25000 − Σ limits 102000
  expect(base).toEqual(expect.objectContaining({ freeCents: -6500, perDayCents: -210, savingsCents: 25000, gapCents: 6500 }));
  const gym = simulatePlan(inputs, [{ key: 'uiteten', deltaCents: -2000 }], [7], 20000);
  expect(gym.freeCents).toBe(-6500 + 2000 + 2900 + 5000);
  expect(gym.rows.find((r) => r.key === 'uiteten')!.limitCents).toBe(7000);
  expect(simulatePlan(inputs, [{ key: 'koffie', deltaCents: -99999 }], []).rows.find((r) => r.key === 'koffie')!.limitCents).toBe(0);
});

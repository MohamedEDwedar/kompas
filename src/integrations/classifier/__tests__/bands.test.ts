import { band, bandsFor } from '@/integrations/classifier';

// The bands (config/classifier.json): act ≥ 0.80, ask ≥ 0.50, ignore below, per task with overrides. Every call site
// bands through band(); the thresholds live nowhere else.

let mockTasks: Record<string, { act?: number; ask?: number }> | undefined;
jest.mock('../../../../config/classifier.json', () => {
  const actual = jest.requireActual('../../../../config/classifier.json');
  return { ...actual, bands: { act: actual.bands.act, ask: actual.bands.ask, get tasks() { return mockTasks ?? actual.bands.tasks; } } };
});
beforeEach(() => { mockTasks = undefined; });

test.each([
  [0.8, 'act'],
  [0.79, 'ask'],
  [0.5, 'ask'],
  [0.49, 'ignore'],
  [0, 'ignore'],
  [1, 'act'],
] as const)('default bands: %s → %s', (c, b) => {
  expect(band('categorise', c)).toBe(b);
  expect(band('mailTriage', c)).toBe(b);
});

test('the shipped config: 0.80 / 0.50 by default; the tone guard acts from 0.50 (spec §3 M8, stricter on purpose)', () => {
  expect(bandsFor('categorise')).toEqual({ act: 0.8, ask: 0.5 });
  expect(bandsFor('an-unknown-task')).toEqual({ act: 0.8, ask: 0.5 });
  expect(bandsFor('toneGuard')).toEqual({ act: 0.5, ask: 0.5 });
  expect(band('toneGuard', 0.5)).toBe('act');
  expect(band('toneGuard', 0.49)).toBe('ignore');
  expect(band('categorise', 0.5)).toBe('ask');
});

test('a per-task override replaces only the thresholds it names', () => {
  mockTasks = { storeMatch: { act: 0.9 }, wishMatch: { ask: 0.6 } };
  expect(bandsFor('storeMatch')).toEqual({ act: 0.9, ask: 0.5 });
  expect(band('storeMatch', 0.85)).toBe('ask');
  expect(band('storeMatch', 0.9)).toBe('act');
  expect(bandsFor('wishMatch')).toEqual({ act: 0.8, ask: 0.6 });
  expect(band('wishMatch', 0.55)).toBe('ignore');
  // Other tasks keep the defaults.
  expect(bandsFor('categorise')).toEqual({ act: 0.8, ask: 0.5 });
});

test('bands passed in win (the eval harness tunes with them)', () => {
  expect(band('categorise', 0.7, { act: 0.65, ask: 0.5 })).toBe('act');
});

test('an override that puts ask above act, or outside 0–1, is refused', () => {
  mockTasks = { broken: { act: 0.4 }, over: { act: 1.2 } };
  expect(() => bandsFor('broken')).toThrow(/ask ≤ act/);
  expect(() => band('over', 0.9)).toThrow(/broken|over/);
});

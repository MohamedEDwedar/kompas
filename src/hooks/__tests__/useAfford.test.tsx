import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { demoNow } from '@/data/demo/states';
import { loadAffordFacts } from '@/data/repos/afford';
import { affordView, type SplitChoice } from '@/engine/afford';
import { affordHome, type AffordHome } from '@/test-utils/affordHome';
import { testQueryClient, withQueryClient } from '@/test-utils/query';
import { useSession } from '@/state/session';
import { invalidate } from '../queryKeys';
import { useAffordAnswer, useAffordView } from '../useAfford';

// "Can I afford it?" gives no answer while its figures are read, are read again after a change, or could not be read: an answer from old ones could be a wrong yes.
let mockHome: AffordHome;
const mockRead = { hold: null as Promise<void> | null, fails: false };
jest.mock('@/data/db', () => ({ getDb: () => mockHome.db }));
jest.mock('@/lib/clock', () => { const NOW = new Date('2026-10-14T12:00:00+02:00'); return { ...jest.requireActual('@/lib/clock'), useClock: () => NOW }; });
jest.mock('@/data/repos/afford', () => {
  const real = jest.requireActual('@/data/repos/afford');
  return { ...real, loadAffordFacts: jest.fn(async (...a: unknown[]) => { await mockRead.hold; if (mockRead.fails) throw new Error('disk'); return real.loadAffordFacts(...a); }) };
});
const mockLoad = loadAffordFacts as jest.Mock;

let client: QueryClient;
beforeEach(async () => {
  mockHome = await affordHome({ balance: 300000 });
  await mockHome.paid('2026-09-24');
  await mockHome.fresh('2026-10-14');
  Object.assign(mockRead, { hold: null, fails: false });
  mockLoad.mockClear();
  useSession.setState({ demo: false, state: null, lang: 'en' });
  client = testQueryClient();
});
afterEach(() => useSession.setState({ demo: false, state: null }));

const hook = (first: { cents: number | null; on?: string | null; choice?: SplitChoice | null; goalId?: number | null }) =>
  renderHook((p: typeof first) => { const state = useAffordView(p.on ?? null); return { state, answer: useAffordAnswer(state, p.cents, p.choice, p.goalId) }; },
    { initialProps: first, wrapper: ({ children }: { children: ReactNode }) => withQueryClient(children, client) });
const later = () => { let go = () => {}; mockRead.hold = new Promise((done) => { go = done; }); return () => { mockRead.hold = null; go(); }; };

test('no answer while the figures are read; then one read serves every amount and every day', async () => {
  const go = later();
  const { result, rerender } = await hook({ cents: 5000 });
  expect([result.current.state.status, result.current.answer]).toEqual(['loading', null]);
  await act(async () => go());
  await waitFor(() => expect(result.current.answer?.result.answer).toBe('yes'));
  await rerender({ cents: 900000 });
  expect(result.current.answer?.result.answer).toBe('no');
  await rerender({ cents: 5000, on: '2026-12-01' });
  expect(result.current.answer?.result.period.start).toBe('2026-11-24');
  await rerender({ cents: null });
  expect(result.current.answer).toBeNull();
  expect(mockLoad).toHaveBeenCalledTimes(1);
});

test('after a change the old answer is gone until the new figures are there', async () => {
  const { result } = await hook({ cents: 100000 });
  await waitFor(() => expect(result.current.answer?.result.answer).toBe('yes'));
  await mockHome.groceries('2026-10-14', 250000);
  const go = later();
  await act(async () => { void invalidate(client, 'bank'); });
  await waitFor(() => expect(result.current.state.status).toBe('loading'));
  expect(result.current.answer).toBeNull();
  await act(async () => go());
  await waitFor(() => expect(result.current.state.status).toBe('ready'));
  expect(result.current.answer?.result.answer).not.toBe('yes');
});

test('figures that cannot be read: no answer, also not the one of before; Try again reads them again', async () => {
  const { result } = await hook({ cents: 5000 });
  await waitFor(() => expect(result.current.answer).not.toBeNull());
  mockRead.fails = true;
  await act(async () => { void invalidate(client, 'bank'); });
  await waitFor(() => expect(result.current.state.status).toBe('error'));
  expect([result.current.state.view, result.current.answer]).toEqual([undefined, null]);
  mockRead.fails = false;
  await act(async () => result.current.state.retry());
  await waitFor(() => expect(result.current.answer?.result.answer).toBe('yes'));
});

test('your share, and the plan of a wish', async () => {
  await mockHome.share({ id: null, label: 'Internet', cents: 5000, dueDay: 2, payer: 'sa' });
  const { result, rerender } = await hook({ cents: 20000, choice: { mode: 'equal' } });
  await waitFor(() => expect(result.current.answer).toMatchObject({ yourCents: 10000, fellBack: false, result: { fullCents: 20000, sum: { thisCents: 10000 } } }));
  await rerender({ cents: 20000, choice: { mode: 'custom', yourCents: 0 } });
  expect(result.current.answer).toBeNull(); // your share is not typed yet
  await rerender({ cents: 20000, goalId: 7 });
  expect(result.current.answer?.saving).toBeUndefined();
});

test('in the demo: its own figures at once, and nothing is read', async () => {
  useSession.setState({ demo: true });
  const { result } = await hook({ cents: 12000 });
  expect([result.current.state.status, result.current.answer?.result.answer]).toEqual(['ready', 'yes']);
  expect(mockLoad).not.toHaveBeenCalled();
});

// C-27: in the payday state the bunq account must be as new as the other one, or the demo's Assistant has no answer there.
test.each([null, 'payday'] as const)('the demo database can be asked too (%s)', async (state) => {
  const { db } = makeTestDb();
  await seedDemo(db, state);
  const now = demoNow(state), facts = await jest.requireActual<typeof import('@/data/repos/afford')>('@/data/repos/afford').loadAffordFacts(db, now);
  expect(affordView(facts, null)).toMatchObject({ ready: true });
});

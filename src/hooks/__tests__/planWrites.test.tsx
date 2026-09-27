import type { ReactNode } from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { goals, incomeSources } from '@/data/schema';
import { upsertCandidates } from '@/data/repos/planWrite';
import { listCandidates } from '@/data/repos/candidates';
import type { Db } from '@/data/db';
import { useConfirmCandidate, useDismissCandidate, useConfirmAllSure, useSaveIncome, useSaveGoal } from '../usePlanWrites';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

function setup() {
  // No gc timers: a pending 5-minute cache timer would keep jest from exiting.
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { invalidate, wrapper };
}
const cand = { kind: 'commitment' as const, merchantKey: 'name:ZIGGO', displayName: 'Ziggo', cadence: 'monthly' as const, medianAmountCents: 5200, typicalDay: 10, typicalMonth: null, occurrences: 6, firstSeen: '2026-04-10', lastSeen: '2026-09-10', seen: [], confidence: 1, suggestedCategoryId: null, role: null };

beforeEach(async () => {
  mockDb = makeTestDb().db;
  await seedTaxonomyAndRules(mockDb);
});

test('confirm, dismiss and confirm-all write through the repo and refresh every screen', async () => {
  await upsertCandidates(mockDb, [cand, { ...cand, merchantKey: 'name:DISNEY', displayName: 'Disney+' }, { ...cand, merchantKey: 'name:ODIDO', displayName: 'Odido' }], new Set());
  const [a, b] = await listCandidates(mockDb, false);
  const { invalidate, wrapper } = setup();
  const confirm = (await renderHook(() => useConfirmCandidate(), { wrapper })).result;
  await act(() => confirm.current.mutateAsync({ kind: 'commitment', id: a.id, patch: { amountCents: 5000 } }));
  expect(invalidate).toHaveBeenCalledTimes(1);
  const dismiss = (await renderHook(() => useDismissCandidate(), { wrapper })).result;
  await act(() => dismiss.current.mutateAsync({ kind: 'commitment', id: b.id }));
  const all = (await renderHook(() => useConfirmAllSure(), { wrapper })).result;
  let n = 0;
  await act(async () => { n = await all.current.mutateAsync(); });
  expect(n).toBe(1);
  expect(await listCandidates(mockDb, false)).toEqual([]);
  expect(invalidate).toHaveBeenCalledTimes(3);
});

test('saveIncome with makePrimary creates the Buffer; saveGoal stores a goal', async () => {
  const { wrapper } = setup();
  const income = (await renderHook(() => useSaveIncome(), { wrapper })).result;
  await act(() => income.current.mutateAsync({ label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, makePrimary: true }));
  expect((await mockDb.select().from(incomeSources))[0].isPrimary).toBe(1);
  const goal = (await renderHook(() => useSaveGoal(), { wrapper })).result;
  await act(() => goal.current.mutateAsync({ label: 'Laptop', targetCents: 140000, monthlyContributionCents: 10000, deadline: null, manualBalanceCents: null }));
  expect((await mockDb.select().from(goals)).map((g) => [g.label, g.isBuffer])).toEqual([['Buffer', 1], ['Laptop', 0]]);
});

// Phase 2 Task 8: the Plan models carry what their sheets edit.
test('income, provision and goal models carry their edit rows', () => {
  const { buildIncome } = require('../useIncome');
  const m = buildIncome({ now: new Date(), lang: 'nl', payday: 24, incomeSeen: [], incomeSources: [{ id: 4, label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true, confirmed: true, detectedSeen: null, initials: null }] });
  expect(m.sources[0].edit).toEqual({ id: 4, label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true });
  const { buildGoals } = require('../useGoals');
  const g = buildGoals({ now: new Date(), lang: 'nl', goals: [{ id: 1, label: 'Buffer', targetCents: 155000, monthlyContributionCents: 24500, deadline: null, savingsAccountShort: '', manualBalanceCents: 0, savedCents: 0, isBuffer: true }] });
  expect(g.buffer.edit).toEqual({ id: 1, label: 'Buffer', targetCents: 155000, monthlyContributionCents: 24500, deadline: null, manualBalanceCents: 0 });
});

import type { ReactNode } from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { affordHome } from '@/test-utils/affordHome';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { eq } from 'drizzle-orm';
import { accounts, alerts, commitments, goals, incomeSources, transactions, wishlist } from '@/data/schema';
import { upsertCandidates } from '@/data/repos/planWrite';
import { listRecorded } from '@/test-utils/recorded';
import { listDismissedKeys } from '@/data/repos/planWrite';
import type { Db } from '@/data/db';
import * as alertStep from '@/services/alerts/evaluateAlerts';
import { useAnswerQuestion } from '../useAlertWrites';
import { setSetting } from '@/data/repos/settings';
import type { Bought } from '@/data/repos/wishlist';
import { useBuy, useDeactivateCommitment, useDecideWish, useDeleteCommitment, useDeleteIncome, useSaveAffordWish, useSaveCommitment, useSaveIncome, useSaveGoal, useSavePlannedWish, useUndoBought } from '../usePlanWrites';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const mockReschedule = jest.fn();
jest.mock('@/services/notifications/Scheduler', () => ({ requestReschedule: () => mockReschedule() }));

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
  await seedTaxonomy(mockDb);
});

// Performance A: a plan write refreshes the queries that read the plan or its transactions — Today, Plan, the lists —
// and leaves the rest (Chat, Diagnostics, the settings) cached.
const rootsOf = (spy: jest.SpyInstance) => new Set(spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey[0]));
test('save and delete a fixed cost and delete an income write through the repo and refresh the screens that show the plan', async () => {
  await upsertCandidates(mockDb, [cand, { ...cand, merchantKey: 'name:DISNEY', displayName: 'Disney+' }, { ...cand, kind: 'income', merchantKey: 'iban:NL01', displayName: 'Werkgever', role: null }], new Set());
  const [a, b, inc] = await listRecorded(mockDb);
  const { invalidate, wrapper } = setup();
  const save = (await renderHook(() => useSaveCommitment(), { wrapper })).result;
  await act(() => save.current.mutateAsync({ id: a.id, label: 'Ziggo', amountCents: 5000, cadence: 'monthly', dueDay: 10, dueMonth: null, categoryKey: 'abonnementen' }));
  expect((await mockDb.select().from(commitments))[0]).toEqual(expect.objectContaining({ amountCents: 5000, confirmed: 1 }));
  const roots = rootsOf(invalidate);
  for (const r of ['today', 'plan', 'fixed', 'transactions', 'budgets']) expect(roots).toContain(r);
  for (const r of ['chat', 'diagnostics', 'settingsSnapshot', 'backups', 'tasks']) expect(roots).not.toContain(r);
  expect(invalidate.mock.calls.every((c) => c[0] && (c[0] as { queryKey?: unknown[] }).queryKey)).toBe(true); // never all
  const perWrite = invalidate.mock.calls.length;
  const del = (await renderHook(() => useDeleteCommitment(), { wrapper })).result;
  await act(() => del.current.mutateAsync(b.id));
  const delIncome = (await renderHook(() => useDeleteIncome(), { wrapper })).result;
  await act(() => delIncome.current.mutateAsync(inc.id));
  expect((await listRecorded(mockDb)).map((r) => r.name)).toEqual(['Ziggo']);
  expect([...(await listDismissedKeys(mockDb))].sort()).toEqual(['commitment:name:DISNEY', 'income:iban:NL01']);
  expect(invalidate).toHaveBeenCalledTimes(3 * perWrite);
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
test('income and goal models carry their edit rows', () => {
  const { buildIncome } = require('../useIncome');
  const m = buildIncome({ now: new Date(), lang: 'nl', payday: 24, incomeSeen: [], incomeSources: [{ id: 4, label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true, confirmed: true, detectedSeen: null, initials: null }] });
  expect(m.sources[0].edit).toEqual({ id: 4, label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true });
  const { buildGoals } = require('../useGoals');
  const g = buildGoals({ now: new Date(), lang: 'nl', goals: [{ id: 1, label: 'Buffer', targetCents: 155000, monthlyContributionCents: 24500, deadline: null, savingsAccountShort: '', manualBalanceCents: 0, savedCents: 0, isBuffer: true }] });
  expect(g.buffer.edit).toEqual({ id: 1, label: 'Buffer', targetCents: 155000, monthlyContributionCents: 24500, deadline: null, manualBalanceCents: 0 });
});

test('saving a fixed cost with an end date writes its reminders at once; without one it does not run the rules', async () => {
  await upsertCandidates(mockDb, [cand], new Set());
  const [a] = await listRecorded(mockDb);
  const { wrapper } = setup();
  const save = (await renderHook(() => useSaveCommitment(), { wrapper })).result;
  const base = { id: a.id, label: 'Ziggo', amountCents: 5200, cadence: 'monthly' as const, dueDay: 10, dueMonth: null, categoryKey: 'abonnementen' };
  await act(() => save.current.mutateAsync(base));
  expect(await mockDb.select().from(alerts).where(eq(alerts.kind, 'contract_expiring'))).toHaveLength(0);
  await act(() => save.current.mutateAsync({ ...base, endDate: '2099-03-01', noticeDays: 30 }));
  expect((await mockDb.select().from(alerts).where(eq(alerts.kind, 'contract_expiring'))).map((r) => r.dedupeKey.split(':')[2])).toEqual(['2099-01-16', '2099-01-30']);
});

// C10: the reminders of a cost that ended leave the alerts, so the phone's own notifications are scheduled again.
test('deleting, ending or answering "Yes, end it" reschedules the notifications', async () => {
  mockReschedule.mockClear();
  await upsertCandidates(mockDb, [cand, { ...cand, merchantKey: 'name:DISNEY', displayName: 'Disney+' }], new Set());
  const [a, b] = await listRecorded(mockDb);
  const { wrapper } = setup();
  const del = (await renderHook(() => useDeleteCommitment(), { wrapper })).result;
  await act(() => del.current.mutateAsync(a.id));
  expect(mockReschedule).toHaveBeenCalledTimes(1);
  const end = (await renderHook(() => useDeactivateCommitment(), { wrapper })).result;
  await act(() => end.current.mutateAsync(b.id));
  expect(mockReschedule).toHaveBeenCalledTimes(2);
  const answer = (await renderHook(() => useAnswerQuestion(), { wrapper })).result;
  await act(() => answer.current.mutateAsync({ alertId: 1, yes: true }));
  expect(mockReschedule).toHaveBeenCalledTimes(3);
});

// Clarity C7: what the sheet "Can I afford it?" and a wish write. Every answer is worked out again, and the reminders follow.
test('a wish, a saving plan and a thing bought at once are stored, and the answers and Today are read again', async () => {
  await setSetting(mockDb, 'payday', 24);
  const { invalidate, wrapper } = setup();
  const { result } = await renderHook(() => ({ wish: useSaveAffordWish(), plan: useSavePlannedWish(), buy: useBuy(), undo: useUndoBought(), decide: useDecideWish() }), { wrapper });
  const expectRead = () => { for (const r of ['afford', 'today', 'wishlist', 'goals', 'due', 'inbox']) expect([r, rootsOf(invalidate).has(r)]).toEqual([r, true]); invalidate.mockClear(); };
  await act(() => result.current.wish.mutateAsync({ label: 'Tent', amountCents: 24000, yourCents: 12000, from: { answer: 'notYet', fitsOn: '2027-01-24', day: '2026-12-20' } }));
  expectRead();
  await act(() => result.current.plan.mutateAsync({ label: 'Rome', fullCents: 200000, yourCents: 200000, plan: { perPeriodCents: 100000, periods: 2, lastCents: 100000, startsOn: '2027-01-24', readyOn: '2027-02-24' } }));
  expectRead();
  let bought: Bought | undefined;
  await act(async () => { bought = await result.current.buy.mutateAsync({ label: 'Lamp', amountCents: 4000, yourCents: null }); });
  expectRead();
  await act(async () => { await result.current.undo.mutateAsync(bought!); });
  expectRead();
  await act(async () => { bought = await result.current.buy.mutateAsync({ wishId: 2 }); });
  expect(bought).toMatchObject({ id: 2, wasWish: true, plan: { deadline: '2027-02-24' } });
  await act(async () => { await result.current.decide.mutateAsync({ id: 1, outcome: 'stop' }); });
  expect((await mockDb.select().from(wishlist)).map((w) => [w.label, w.status, w.amountCents, w.yourCents, w.fitsOn, w.goalId])).toEqual([['Tent', 'parked', 24000, 12000, '2027-01-24', null], ['Rome', 'bought', 200000, null, '2027-02-24', 1]]);
  expect(mockReschedule).toHaveBeenCalled();
});

test('the alert rules fail after the write: it is saved all the same, so nobody saves it twice', async () => {
  await setSetting(mockDb, 'payday', 24);
  const { wrapper } = setup();
  const { result } = await renderHook(() => useBuy(), { wrapper });
  const rules = jest.spyOn(alertStep, 'evaluateAlerts').mockRejectedValueOnce(new Error('disk'));
  await act(async () => { expect(await result.current.mutateAsync({ label: 'Lamp', amountCents: 4000, yourCents: null })).toMatchObject({ id: 1 }); });
  expect(rules).toHaveBeenCalled();
  rules.mockRestore();
  expect(await mockDb.select().from(wishlist)).toHaveLength(1);
});

test('"I bought it" for what the bank has shown already: the Inbox asks whether that was it (C-63)', async () => {
  const now = new Date(), day = (back: number) => new Date(now.getTime() - back * 86_400_000).toISOString().slice(0, 10);
  const [{ id: accountId }] = await mockDb.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', createdAt: 't' }).returning({ id: accounts.id });
  await mockDb.insert(transactions).values([[1, 'VAN HAREN'], [20, 'Bistro']].map(([back, displayName], i) => ({ accountId, bookingDate: day(Number(back)), amountCents: -8000, descriptionRaw: 'x', displayName: String(displayName), merchantKey: `name:${i}`, source: 'camt' as const, dedupeHash: `h${i}`, createdAt: 't' })));
  const { wrapper } = setup();
  const { result } = await renderHook(() => useBuy(), { wrapper });
  await act(async () => { await result.current.mutateAsync({ label: 'Shoes', amountCents: 8000, yourCents: null }); });
  const asked = await mockDb.select().from(alerts).where(eq(alerts.kind, 'wish_match_question'));
  expect(asked.map((a) => JSON.parse(a.payloadJson))).toEqual([expect.objectContaining({ payee: 'VAN HAREN', wish: 'Shoes' })]);
});

describe('saved from "in November", where a tax falls: it fits on 24 November (C-64, C-75)', () => {
  // Wednesday 14 October: 3.000 - 1.000 - `spent` left for 10 days. November has 500 (a tax of 1.500), and from 24 November there is 2.000.
  const saved = async (spent: number) => {
    jest.useFakeTimers({ now: new Date('2026-10-14T12:00:00+02:00'), doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'performance', 'hrtime'] });
    try {
      const h = await affordHome({ balance: 220000 - spent });
      mockDb = h.db;
      await h.paid('2026-09-24');
      await h.cost('Huur', 100000, 1, {}, '2026-10-01');
      await h.cost('Belasting', 150000, 5, { cadence: 'yearly', dueMonth: 11, reserveCents: 0 });
      await h.groceries('2026-10-05', spent);
      await h.fresh('2026-10-14');
      const { result } = await renderHook(() => useSaveAffordWish(), { wrapper: setup().wrapper });
      await act(async () => { await result.current.mutateAsync({ label: 'Bank', amountCents: 60000, yourCents: null, from: { answer: 'notYet', fitsOn: '2026-11-24', day: '2026-11-01' } }); });
      const reminders = await h.db.select().from(alerts).where(eq(alerts.kind, 'wish_decide'));
      return [(await h.db.select().from(wishlist))[0].fitsOn, reminders.map((a) => a.scheduledFor)];
    } finally { jest.useRealTimers(); }
  };
  test('it fits today already: no reminder tonight, but on that payday', async () => {
    expect(await saved(50000)).toEqual([null, ['2026-11-24T18:00:00']]); // 900 of 1.500 stays
  });
  test('it does not fit today: the day it fits, which the reminders move', async () => {
    expect(await saved(130000)).toEqual(['2026-11-24', ['2026-11-24T18:00:00']]); // 100 of 700 would stay
  });
});

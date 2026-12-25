import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { useSession, type Lang } from '@/state/session';
import { testQueryClient, withQueryClient } from '@/test-utils/query';
import { buildIncome, useIncome } from '../useIncome';
import { useFixedDetail } from '../useFixedDetail';
import { useGoals } from '../useGoals';
import { usePlan } from '../usePlan';

// Clarity C6: an income or a cost whose month nobody knows says so, and carries no month to its sheet (Screen/PlanIncome-NoMonth, PlanFixedDetail-NoMonth).
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
afterEach(() => useSession.setState({ lang: 'en', demo: false, state: null }));

const source = (o: object) => ({ id: 4, label: 'Vakantiegeld', amountCents: 196000, cadence: 'yearly' as const, dayOfMonth: null, month: null, isPrimary: false, confirmed: true, detectedSeen: null, initials: null, ...o });
const build = (o: object, lang: Lang = 'en') => buildIncome({ now: new Date('2026-09-13T12:00:00+02:00'), lang, payday: 24, incomeSeen: [], incomeSources: [source(o)] }).sources[0];

test('a yearly income without a month reads "yearly" and says the month is not known; its sheet gets none', () => {
  expect(build({})).toMatchObject({ meta: 'yearly', monthUnknown: true, edit: { cadence: 'yearly', month: null, dayOfMonth: null } });
  expect(build({}, 'nl').meta).toBe('jaarlijks');
});

test('one with a month, a monthly one and a once-off one do not', () => {
  expect(build({ month: 5 })).toMatchObject({ meta: 'yearly, May' });
  for (const o of [{ month: 5 }, { cadence: 'monthly', dayOfMonth: 24 }, { cadence: 'fourweekly' }, { cadence: 'once' }]) expect(build(o).monthUnknown).toBeFalsy();
});

async function read<T>(hook: () => { data?: T | undefined }): Promise<T> {
  const client = testQueryClient();
  const { result, unmount } = await renderHook(hook, { wrapper: ({ children }: { children: ReactNode }) => withQueryClient(children, client) });
  await waitFor(() => expect(result.current.data).toBeDefined());
  const data = result.current.data as T;
  await unmount();
  return data;
}

test('the demo frames without a month', async () => {
  mockDb = makeTestDb().db;
  await seedDemo(mockDb, 'nomonth');
  useSession.setState({ demo: true, state: 'nomonth' });
  const income = await read(useIncome);
  expect(income.sources.map((s) => [s.id, s.meta, !!s.monthUnknown])).toEqual([
    [1, 'monthly, 24th', false], [2, 'yearly', true], [3, 'yearly, December', false],
  ]);
  expect(income.sources[1].name).toBe('Holiday allowance');
  const cost = (await read(() => useFixedDetail(15)))!;
  expect(cost).toMatchObject({ label: 'Holiday', meta: 'yearly', yearly: { dueMonth: null, reserveCents: 10000, calculated: true } });
});

// Screen/PlanSavings-Empty: a payday and no booking yet. The goals stand there; the empty Plan hub of the same state has none.
test('the demo\'s empty state keeps the goals on Savings', async () => {
  mockDb = makeTestDb().db;
  await seedDemo(mockDb, 'empty');
  useSession.setState({ demo: true, state: 'empty' });
  const m = await read(useGoals);
  expect(m.buffer).toMatchObject({ valueText: '€960', meta: 'of €3,000 · 32 %', note: '€250 per month · on track' });
  expect(m.afterBuffer).toMatchObject([{ label: 'New laptop', sub: '€1,400 · after buffer' }]);
  expect((await read(usePlan)).empty).toBe(true);
});

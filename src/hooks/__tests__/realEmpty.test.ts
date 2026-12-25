import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, alerts, incomeSources, settings, transactions } from '@/data/schema';
import { useSession } from '@/state/session';
import type { Db } from '@/data/db';
import { useToday } from '../useToday';
import { usePlan } from '../usePlan';
import { useChat } from '../useChat';
import { useInbox } from '../useInbox';
import { useTransactions } from '../useTransactions';

// #25: every tab picks its empty/first-run state from the data of a real (non-demo) database, not only
// from the demo's ?state= overlay. No seedDemo here: just the app's own migrations.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

function run<T>(hook: () => { data?: T }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return renderHook(hook, { wrapper });
}
async function dataOf<T>(hook: () => { data?: T }): Promise<T> {
  const { result } = await run(hook);
  await waitFor(() => expect(result.current.data).toBeDefined());
  return result.current.data as T;
}

async function addTransaction(db: Db) {
  const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening •••• 6789', createdAt: '2026-09-01T00:00:00.000Z' }).returning({ id: accounts.id });
  await db.insert(transactions).values({
    accountId: a.id, bookingDate: '2026-09-10', amountCents: -1250, descriptionRaw: 'BEA, Betaalpas · JUMBO VEGHEL', merchantKey: 'jumbo',
    source: 'camt', dedupeHash: 'test-1', createdAt: '2026-09-10T10:00:00.000Z',
  });
}

beforeEach(() => {
  mockDb = makeTestDb().db;
  useSession.setState({ demo: false, state: null, lang: 'nl' });
});
afterAll(() => useSession.setState({ demo: false, state: null, lang: 'en' }));

test('Today on an empty database is the first-run checklist, all steps open, sources next', async () => {
  const m = await dataOf(useToday);
  expect(m.setup).toBe(true);
  expect(m.paydayBanner).toBe(false);
  expect([m.hero, m.cycle]).toEqual([null, null]);
  expect(m.latest).toEqual([]);
  expect(m.sync.state).toBe('never');
  // kompas-ui-spec.md §5.1 (27 Sep 2026): a checklist instead of banners; none of the demo's literal subs
  // ("Gevonden: € 3.300 op de 24e") on a real database.
  expect(m.banners).toEqual([]);
  expect(m.setupChecklist?.steps.map((s) => [s.key, s.state])).toEqual([['sources', 'next'], ['payday', 'open'], ['backup', 'open']]);
  expect(m.setupChecklist?.steps[1].sub).toBeUndefined();
  expect(m.setupChecklist?.remaining).toBe('Nog 3 stappen');
});

test('Today with transactions but no payday is the no-payday state; with a payday it is the data layout', async () => {
  await addTransaction(mockDb);
  const noPayday = await dataOf(useToday);
  expect(noPayday.setup).toBe(false);
  expect(noPayday.paydayBanner).toBe(true);
  expect(noPayday.banners.map((b) => [b.sheet ?? b.route, b.sub])).toEqual([['income', undefined], ['/settings/backup', 'Na 7 dagen verplicht']]);
  expect(noPayday.latest).toHaveLength(1);

  await mockDb.insert(settings).values({ key: 'payday', value: '24', updatedAt: '2026-09-01T00:00:00.000Z' });
  const data = await dataOf(useToday);
  expect([data.setup, data.paydayBanner]).toEqual([false, false]);
  // Only the backup banner stays, until a folder and a passphrase are set.
  expect(data.banners.map((b) => b.route)).toEqual(['/settings/backup']);
  await mockDb.insert(settings).values([
    { key: 'backup.folderUri', value: '"content://x"', updatedAt: 'x' },
    { key: 'backup.passphraseSet', value: 'true', updatedAt: 'x' },
  ]);
  expect((await dataOf(useToday)).banners).toEqual([]);
  expect(data.hero).not.toBeNull();
});

test('Plan on an empty database is Screen/Plan-Empty; one stored income source ends it', async () => {
  expect((await dataOf(usePlan)).empty).toBe(true);
  await mockDb.insert(settings).values({ key: 'payday', value: '24', updatedAt: '2026-09-01T00:00:00.000Z' });
  await mockDb.insert(incomeSources).values({ label: 'Salaris', amountCents: 250000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1 });
  expect((await dataOf(usePlan)).empty).toBe(false);
});

test('Chat outside demo is the empty state (no demo thread leaks); demo keeps the thread', async () => {
  const real = (await run(() => ({ data: useChat() }))).result.current.data!;
  expect(real.thread).toBeNull();
  expect(real.suggestions).toHaveLength(4);
  await act(() => useSession.setState({ demo: true }));
  expect((await run(() => ({ data: useChat() }))).result.current.data!.thread).not.toBeNull();
});

test('Inbox and Transactions on an empty database return no rows (their screens show the empty state)', async () => {
  expect(await dataOf(useInbox)).toEqual([]);
  expect(await dataOf(() => useTransactions())).toEqual([]);
});

test('a stored weekly_review row (a kind that raises nothing any more) still reads in the Inbox', async () => {
  await mockDb.insert(alerts).values({ kind: 'weekly_review', dedupeKey: 'weekly_review:2026-09-13', payloadJson: '{"todo":4,"minutes":2}', severity: 'info', createdAt: '2026-09-10T10:00:00.000Z' });
  const rows = await dataOf(useInbox);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ link: null });
});

test('outside demo an alert never takes the demo copy table\'s sentence, link or toast, even on a matching key', async () => {
  await mockDb.insert(alerts).values({ kind: 'commitment_detected', dedupeKey: 'commitment_detected:11', payloadJson: '{}', severity: 'info', createdAt: '2026-09-10T10:00:00.000Z' });
  const [row] = await dataOf(useInbox);
  expect(row).toMatchObject({ title: 'commitment_detected', body: '', link: null, toast: null });
});

// Auto-record: a detected main salary sets the payday itself; Today then shows cycles and one quiet line instead of the prompt.
test('Today records the detected main income as the payday and says so in one quiet line', async () => {
  await addTransaction(mockDb);
  const { upsertCandidates } = require('@/data/repos/planWrite');
  await upsertCandidates(mockDb, [{ kind: 'income', merchantKey: 'iban:NL01', displayName: 'Werkgever', cadence: 'monthly', medianAmountCents: 245000, typicalDay: 24, typicalMonth: null, occurrences: 6, firstSeen: '2026-04-24', lastSeen: '2026-09-24', seen: [], confidence: 1, suggestedCategoryId: null, role: 'primary-income' }], new Set());
  const m = await dataOf(useToday);
  expect(m.payday).toBe(24);
  expect(m.paydayBanner).toBe(false);
  expect(m.banners[0]).toEqual(expect.objectContaining({ title: 'Salarisdag: de 24e, uit je inkomen', sheet: 'income', action: 'Wijzig', sheetProps: { edit: expect.objectContaining({ label: 'Werkgever', dayOfMonth: 24, isPrimary: true }) } }));
});

// Phase 3: Today on real data comes from the engine — only confirmed fixed costs, each in the cycle it is due.
test('Today\'s hero counts only confirmed fixed costs, and a yearly one as what it sets aside each period', async () => {
  jest.useFakeTimers({ now: new Date('2026-09-13T12:00:00+02:00'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask', 'clearTimeout', 'clearInterval'] });
  try {
    const { commitments, categories } = require('@/data/schema');
    const { seedTaxonomy } = require('@/data/seed');
    const { eq } = require('drizzle-orm');
    await seedTaxonomy(mockDb);
    const [wonen] = await mockDb.select({ id: categories.id }).from(categories).where(eq(categories.key, 'wonen'));
    await addTransaction(mockDb);
    await mockDb.insert(settings).values({ key: 'payday', value: '24', updatedAt: 't' });
    await mockDb.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 });
    await mockDb.insert(commitments).values([
      { label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 1, categoryId: wonen.id, confirmed: 1, active: 1 },
      { label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryId: wonen.id, confirmed: 1, active: 1 },
      { label: 'Voorgesteld', amountCents: 5000, cadence: 'monthly', dueDay: 5, categoryId: wonen.id, confirmed: 0, active: 1 },
    ]);
    const m = await dataOf(useToday);
    // 3000 − 1000 (rent) − 20 (a twelfth of the water board, due in March; the proposal is not confirmed) = 1980, 11 days left
    expect(m.explain).toMatchObject({ incomeCents: 300000, fixedCents: 100000, provisionsCents: 2000, freeCents: 198000 });
    expect(m.fixed.next).toMatchObject({ label: 'Huur' });
  } finally {
    jest.useRealTimers();
  }
});

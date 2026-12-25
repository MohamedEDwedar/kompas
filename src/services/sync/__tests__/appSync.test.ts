import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting } from '@/data/repos/settings';
import { shareSettlements, syncRuns } from '@/data/schema';
import { createHouseholdRow, addMember } from '@/sharing/repo';
import { upsertAccount, insertTransactions } from '@/data/repos/import';

const mockDb = makeTestDb().db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/bank/credentials', () => ({ aggregatorFromStore: async () => null }));
jest.mock('@/integrations/backup/BackupService', () => ({ maybeBackup: async () => 'skipped' }));
// Phase 6a: the reschedule step runs against a device without notification permission.
jest.mock('@/platform/registry', () => ({ ...jest.requireActual('@/platform/registry'), notifications: () => ({ ensurePermission: async () => false, permissionState: async () => 'denied', ensureChannels: async () => {}, cancelAllKompas: async () => {}, schedule: async () => 'x', list: async () => [], onTap: () => () => {} }) }));
// Deferred item 3: after the sync, the closed period's narration goes into its inbox message.
const mockNarrate = jest.fn(async () => false);
jest.mock('@/integrations/llm/narration', () => ({ narrateClosedCycle: (...a: unknown[]) => mockNarrate(...(a as [])) }));
// The incoming texts: after the sync, on their own (services/translate/__tests__/step.test.ts).
const mockTranslate = jest.fn(async (..._a: unknown[]) => ({ stored: 0 }));
jest.mock('@/services/translate/step', () => ({ translateIncoming: (...a: unknown[]) => mockTranslate(...a) }));
// Task 7: the mail step's onTask hook raises the task alerts; the real step runs, spied on.
jest.mock('@/integrations/mail/sync', () => {
  const actual = jest.requireActual('@/integrations/mail/sync');
  return { ...actual, runMailStep: jest.fn(actual.runMailStep) };
});
import { runMailStep } from '@/integrations/mail/sync';
import { onTaskSaved } from '@/services/alerts/tasks';
import { useSession } from '@/state/session';
import { log } from '@/lib/log';
import { FOREGROUND_GAP_MS, resetSyncThrottle, runAppSync, setSyncInvalidate, useSyncState } from '../appSync';

test('a run without a bank: rollover, post-processing, alerts, backup; the screens refresh; state goes back to idle', async () => {
  const invalidate = jest.fn();
  setSyncInvalidate(invalidate);
  const p = runAppSync('manual');
  expect(useSyncState.getState().running).toBe(true);
  const s = await p;
  expect(s.steps.map((x) => x.name)).toEqual(['rollover', 'bank', 'receipts', 'repairs', 'mail', 'postProcess', 'settle', 'healthBackfill', 'share', 'agendaAlerts', 'lists', 'stores', 'alerts', 'reschedule', 'backup', 'history']);
  expect(s.steps.find((x) => x.name === 'reschedule')?.status).toBe('ok');
  expect(s.steps.every((x) => x.status !== 'error')).toBe(true);
  expect(invalidate).toHaveBeenCalled();
  expect(useSyncState.getState()).toMatchObject({ running: false, last: s });
  expect(await getSetting(mockDb, 'lastSyncAt')).toBe(s.finishedAt);
  expect((await mockDb.select().from(syncRuns)).map((r) => r.job)).toEqual(['sync']);
});

test('after the sync, the period-close message is narrated in the app\'s language; the screens refresh when it changed', async () => {
  const invalidate = jest.fn();
  setSyncInvalidate(invalidate);
  useSession.setState({ lang: 'ar' });
  mockNarrate.mockClear();
  let done!: () => void;
  const narrated = new Promise<void>((r) => { done = r; });
  mockNarrate.mockImplementationOnce(async () => { done(); return true; });
  await runAppSync('manual');
  await narrated;
  await new Promise((r) => setImmediate(r));
  expect(mockNarrate).toHaveBeenCalledWith(mockDb, 'ar', expect.any(Date));
  expect(invalidate).toHaveBeenCalledTimes(2);
});

describe('incoming texts are translated after the sync, apart from it', () => {
  const settled = () => new Promise((r) => setImmediate(r));
  beforeEach(() => { mockTranslate.mockReset(); mockTranslate.mockResolvedValue({ stored: 0 }); useSession.setState({ lang: 'ar' }); });
  test('once, in the app’s language, when every step is done; the screens refresh only when something was stored', async () => {
    const invalidate = jest.fn();
    setSyncInvalidate(invalidate);
    mockTranslate.mockImplementationOnce(async () => { expect(useSyncState.getState().last?.steps.at(-1)?.name).toBe('history'); return { stored: 2 }; });
    useSyncState.setState({ last: null });
    await runAppSync('manual');
    await settled();
    // Not the database in one toEqual: a difference would print all of it.
    expect(mockTranslate.mock.calls.map(([db, o]) => [db === mockDb, o])).toEqual([[true, { now: expect.any(Date), lang: 'ar' }]]);
    expect(invalidate.mock.calls.map(([c]) => c.translations)).toEqual([false, true]);
    invalidate.mockClear();
    await runAppSync('manual');
    await settled();
    expect(invalidate.mock.calls.map(([c]) => c.translations)).toEqual([false]);
  });
  test('never in the background, and not when the sync itself was skipped', async () => {
    resetSyncThrottle();
    expect((await runAppSync('background')).steps.length).toBeGreaterThan(0);
    await runAppSync('foreground'); // within the 15 minutes
    await settled();
    expect(mockTranslate).not.toHaveBeenCalled();
  });
  test('a translation that never ends holds nothing up, and one that fails is logged without a text', async () => {
    mockTranslate.mockImplementationOnce(() => new Promise(() => undefined));
    const s = await runAppSync('manual');
    expect([s.steps.every((x) => x.status !== 'error'), useSyncState.getState().running]).toEqual([true, false]);
    log.clear();
    mockTranslate.mockRejectedValueOnce(Object.assign(new Error('Failed query: select 1\nparams: Huur september'), { name: 'DrizzleQueryError', cause: new Error('disk full') }));
    await runAppSync('manual');
    await settled();
    const lines = JSON.stringify(log.entries());
    expect(lines).toContain('translate: after the sync failed');
    expect(lines).not.toContain('Huur');
  });
});

test('the mail step hands each created or changed task to the task alerts', async () => {
  await runAppSync('manual');
  expect(runMailStep).toHaveBeenCalledWith(mockDb, expect.any(Date), expect.objectContaining({ force: true, onTask: onTaskSaved }));
});

// Performance A: the app's own syncs (open, foreground, background) run at most once per 15 minutes; pull-to-refresh always.
test('a foreground sync within 15 minutes of the last one does nothing; a manual one runs', async () => {
  resetSyncThrottle();
  const first = await runAppSync('foreground');
  expect(first.steps.length).toBeGreaterThan(0);
  expect(await runAppSync('foreground')).toMatchObject({ steps: [] });
  expect(await runAppSync('open')).toMatchObject({ steps: [] });
  expect((await runAppSync('manual')).steps.length).toBeGreaterThan(0);
  expect(FOREGROUND_GAP_MS).toBe(15 * 60_000);
});

test('household sharing: a bank credit that paid a received settle-up is linked by the sync (after post-processing)', async () => {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  await createHouseholdRow(mockDb, { name: 'Home', myMemberId: 'a'.repeat(32), now });
  for (const [id, name] of [['a'.repeat(32), 'Sam'], ['b'.repeat(32), 'Sara']]) await addMember(mockDb, { id, name, color: 'brand', publicKey: 'x', joinedAt: now.toISOString() });
  await mockDb.insert(shareSettlements).values({ fromId: 'b'.repeat(32), toId: 'a'.repeat(32), amountCents: 4321, day, createdAt: now.toISOString() });
  const accountId = await upsertAccount(mockDb, { iban: 'NL00ABNA0000009999', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(mockDb, [{ accountId, bookingDate: day, amountCents: 4321, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:x', displayName: 'x', source: 'camt', dedupeHash: 'settle-credit', needsReview: 0, createdAt: 't' }]);
  resetSyncThrottle();
  const s = await runAppSync('manual');
  expect(s.steps.find((x) => x.name === 'settle')?.status).toBe('ok');
  expect((await mockDb.select().from(shareSettlements))[0].transactionId).toBe(inserted[0]);
});

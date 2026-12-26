import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { syncRuns } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { fixtureAggregator } from '@/test-utils/bankFixtures';
import { BankAuthError, BankNetworkError, type BankAggregator } from '@/integrations/bank/types';
import { bankConnections } from '@/data/schema';
import { eq } from 'drizzle-orm';
import { invalidateForSync } from '@/hooks/queryKeys';
import { log } from '@/lib/log';
import * as alertStep from '@/services/alerts/evaluateAlerts';
import { createOrchestrator, hasChanges, type SyncDeps } from '../SyncOrchestrator';

const now = new Date('2026-09-13T12:00:00+02:00');
const client: BankAggregator = fixtureAggregator().agg;

function deps(db: SyncDeps['db'], calls: string[], o: { bank?: BankAggregator | null; fail?: string } = {}): SyncDeps {
  const step = (n: string) => async () => { calls.push(n); if (o.fail === n) throw new Error('boom'); return undefined as never; };
  return {
    db, now: () => now, bankAggregator: async () => o.bank ?? null, invalidate: () => calls.push('invalidate'),
    steps: { rolloverCyclesIfNeeded: step('rollover'), postProcess: async (_db, ids) => { calls.push(`postProcess:${ids.length}`); if (o.fail === 'postProcess') throw new Error('boom'); }, maybeBackup: step('backup') },
  };
}

test('without a bank: runs the steps in order, isolates a failing one, records the run', async () => {
  const { db } = makeTestDb();
  const calls: string[] = [];
  const s = await createOrchestrator(deps(db, calls, { fail: 'rollover' })).runSync('open');
  expect(calls).toEqual(['rollover', 'postProcess:0', 'backup']); // nothing changed (no weekly_review alert any more), so nothing invalidates
  expect(s.steps.map((x) => [x.name, x.status])).toEqual([['rollover', 'error'], ['bank', 'skipped'], ['postProcess', 'ok'], ['alerts', 'ok'], ['backup', 'ok']]);
  expect((await db.select().from(syncRuns)).map((r) => [r.job, r.status])).toEqual([['sync', 'error']]);
  expect(await getSetting(db, 'lastSyncAt')).toBeNull(); // a failed step: the run did not succeed
});

test('with a bank: new rows reach post-processing, one sync_runs row per account, lastSyncAt set', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const calls: string[] = [];
  const s = await createOrchestrator(deps(db, calls, { bank: client })).runSync('manual');
  expect(s.steps.find((x) => x.name === 'bank')).toMatchObject({ status: 'ok', inserted: 9 });
  expect(calls).toContain('postProcess:9');
  const jobs = (await db.select().from(syncRuns)).map((r) => r.job).filter((j) => j !== 'bank' && j !== 'receipts.lidl' && j !== 'receipts.ah');
  expect(jobs).toEqual(expect.arrayContaining(['sync', 'bank:NL00ABNA0000001234', 'bank:NL00ABNA0000005678', 'bank:NL00BUNQ0000009012']));
  expect(await getSetting(db, 'lastSyncAt')).toBe(now.toISOString());
});

test('a second call while running returns at once with no steps', async () => {
  const { db } = makeTestDb();
  const calls: string[] = [];
  const o = createOrchestrator(deps(db, calls));
  const p1 = o.runSync('open');
  expect(o.isRunning()).toBe(true);
  expect(await o.runSync('foreground')).toMatchObject({ steps: [] });
  await p1;
  expect(o.isRunning()).toBe(false);
});

test('manual forces past the 3 h gap; the daily cap still stops it and says cap', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  for (const [c, a] of [[1, 1], [1, 2], [2, 3]]) await setSetting(db, `bank.calls.${c}.${a}`, { '2026-09-13': 4 });
  const s = await createOrchestrator(deps(db, [], { bank: client })).runSync('manual');
  expect(s.steps.find((x) => x.name === 'bank')?.status).toBe('cap');
  expect(await getSetting(db, 'lastSyncAt')).not.toBe(now.toISOString());
});

// Deferred item 4 (phone spec §19: a typical run under 5 s): a slower run leaves a warning in the log.
test('a run over 5 s logs a warning with its duration; a quick one does not', async () => {
  const { log } = require('@/lib/log') as typeof import('@/lib/log');
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => {});
  const { db } = makeTestDb();
  let t = Date.parse('2026-09-13T10:00:00Z');
  const slow = { ...deps(db, []), now: () => new Date((t += 2000)) }; // every step "takes" two seconds
  await createOrchestrator(slow).runSync('open');
  expect(warn).toHaveBeenCalledWith('sync slow', expect.objectContaining({ ms: expect.any(Number) }));
  warn.mockClear();
  await createOrchestrator(deps(db, [])).runSync('open');
  expect(warn).not.toHaveBeenCalledWith('sync slow', expect.anything());
  warn.mockRestore();
});

// Performance A: the run says what it changed; the screens refresh for that only, and not at all when nothing changed.
test('the change summary: new bank rows and balances; a quiet run changes only the sync time; a failed quiet run nothing', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const seen: unknown[] = [];
  const d = (bank: BankAggregator | null, fail?: string): SyncDeps => ({ ...deps(db, [], { bank, fail }), invalidate: (c) => seen.push(c) });
  const first = await createOrchestrator(d(client)).runSync('manual');
  expect(first.changes).toMatchObject({ transactions: 9, accounts: true, lastSync: true });
  expect(seen).toEqual([first.changes]);
  const quiet = await createOrchestrator(d(null)).runSync('open');
  expect(quiet.changes).toEqual({ transactions: 0, cycles: 0, alerts: 0, tasks: 0, receipts: 0, plan: false, accounts: false, mail: false, backups: false, stores: false, lists: false, share: false, lastSync: true, alertsClosed: false });
  expect(seen).toHaveLength(2);
  await createOrchestrator(d(null, 'backup')).runSync('open'); // failed: no new sync time, and nothing else moved
  expect(seen).toHaveLength(2);
});

// Winkels: a store refinement that merged, named, labelled or excluded a store refreshes the store screens; one that
// did nothing (no TypeSafe key: rules only) leaves them.
test('the change summary: the store step', async () => {
  const { db } = makeTestDb();
  const withStores = (r: Record<string, number>): SyncDeps => ({ ...deps(db, []), steps: { ...deps(db, []).steps, refineStores: async () => r } });
  expect((await createOrchestrator(withStores({ merged: 0, asked: 0, named: 0, labelled: 0, excluded: 0 })).runSync('manual')).changes?.stores).toBe(false);
  expect((await createOrchestrator(withStores({ merged: 1, asked: 1, named: 0, labelled: 0, excluded: 0 })).runSync('manual')).changes?.stores).toBe(true);
});

// Shops repair: the one-time repairs run right after the receipts; replaced receipt lines or re-keyed card rows
// refresh the store screens (and the receipts, or the rows they moved).
test('the change summary: the repairs step', async () => {
  const { db } = makeTestDb();
  const calls: string[] = [];
  const withRepairs = (r: { receipts: number; rekeyed: number }): SyncDeps => ({ ...deps(db, calls), steps: { ...deps(db, calls).steps, syncReceipts: async () => { calls.push('receipts'); return {}; }, repairs: async () => { calls.push('repairs'); return r; } } });
  const quiet = (await createOrchestrator(withRepairs({ receipts: 0, rekeyed: 0 })).runSync('open')).changes!;
  expect(calls.slice(0, 3)).toEqual(['rollover', 'receipts', 'repairs']);
  expect([quiet.stores, quiet.receipts, quiet.transactions]).toEqual([false, 0, 0]);
  const fixed = (await createOrchestrator(withRepairs({ receipts: 2, rekeyed: 0 })).runSync('open')).changes!;
  expect([fixed.stores, fixed.receipts, fixed.transactions]).toEqual([true, 2, 0]);
  const rekeyed = (await createOrchestrator(withRepairs({ receipts: 0, rekeyed: 5 })).runSync('open')).changes!;
  expect([rekeyed.stores, rekeyed.receipts, rekeyed.transactions]).toEqual([true, 0, 5]);
});

// A repair step that fails after doing part of its work (the re-key throws, the receipt repair ran) still refreshes what it changed.
test('the change summary: a failed repairs step keeps the counts on its error', async () => {
  const { db } = makeTestDb();
  const d = { ...deps(db, []), steps: { ...deps(db, []).steps, repairs: async () => { throw Object.assign(new Error('rekey boom'), { counts: { receipts: 2, rekeyed: 0 } }); } } };
  const s = await createOrchestrator(d).runSync('open');
  expect(s.steps.find((x) => x.name === 'repairs')).toMatchObject({ status: 'error' });
  expect([s.changes!.stores, s.changes!.receipts]).toEqual([true, 2]);
});

// Shopping lists: the renewal step runs after post-processing; a renewed list or a ticked item refreshes the lists.
test('the change summary: the lists step', async () => {
  const { db } = makeTestDb();
  const calls: string[] = [];
  const withLists = (r: unknown, pp?: unknown): SyncDeps => ({ ...deps(db, calls), steps: { ...deps(db, calls).steps, ...(pp ? { postProcess: async () => pp } : {}), renewDueLists: async () => { calls.push('lists'); if (r === 'throw') throw new Error('boom'); return r; } } });
  const seen: boolean[] = [];
  const created = await createOrchestrator({ ...withLists({ created: 1 }), invalidate: (c) => seen.push(c.lists) }).runSync('open');
  expect(created.changes?.lists).toBe(true);
  expect(seen).toEqual([true]);
  expect((await createOrchestrator(withLists({ created: 0 })).runSync('open')).changes?.lists).toBe(false);
  expect(hasChanges({ ...(await createOrchestrator(withLists({ created: 0 })).runSync('open')).changes!, lastSync: false })).toBe(false); // lastSync is the "updated at" line only
  const calls2 = calls.length;
  const failed = await createOrchestrator(withLists('throw')).runSync('open');
  expect(failed.steps.find((s) => s.name === 'lists')?.status).toBe('error');
  expect(failed.steps.some((s) => s.name === 'alerts')).toBe(true); // the run went on
  expect(calls.length).toBeGreaterThan(calls2);
  expect((await createOrchestrator(withLists({ created: 0 }, { listsChecked: 2 })).runSync('open')).changes?.lists).toBe(true);
});

// Household sharing: the step runs after post-processing; what arrived maps to the change flags; a carrier error is a result, not a thrown step.
test('the change summary: the share step', async () => {
  const { db } = makeTestDb();
  const withShare = (r: unknown): SyncDeps => ({ ...deps(db, []), steps: { ...deps(db, []).steps, share: async () => { if (r === 'throw') throw new Error('boom'); return r; } } });
  const run = (r: unknown) => createOrchestrator(withShare(r)).runSync('open');
  const got = await run({ sent: 0, received: 3, rejected: 0, areas: new Set(['plan', 'lists', 'tasks', 'receipts']) });
  expect(got.changes).toMatchObject({ plan: true, lists: true, share: true, tasks: 1, receipts: 1 });
  expect((await run({ sent: 1, received: 0, rejected: 0, areas: new Set() })).changes).toMatchObject({ share: true, plan: false, lists: false });
  const err = await run({ sent: 0, received: 0, rejected: 0, areas: new Set(), error: 'folder-gone' });
  expect(err.steps.find((s) => s.name === 'share')?.status).toBe('ok'); // not a thrown step
  expect(err.changes?.share).toBe(true);
  const quiet = await run({ sent: 0, received: 0, rejected: 0, areas: new Set() }); // no household: nothing moved
  expect(quiet.changes?.share).toBe(false);
  expect(hasChanges({ ...quiet.changes!, lastSync: false })).toBe(false);
  const failed = await run('throw');
  expect(failed.steps.find((s) => s.name === 'share')?.status).toBe('error');
  expect(failed.steps.some((s) => s.name === 'alerts')).toBe(true); // the run went on
});

// Deep review C1: post-processing runs on every sync (it retries open rows itself), also with no new bank rows.
test('C1: postProcess changes count even without new bank ids', async () => {
  const { db } = makeTestDb();
  const calls: string[] = [];
  const d = deps(db, calls);
  const s = await createOrchestrator({ ...d, steps: { ...d.steps, postProcess: async () => ({ ruled: 2, llm: 1 }) } }).runSync('open');
  expect(s.changes?.transactions).toBe(3);
});

// Deep review P6: a sync that raised no alerts does not cancel and recreate every OS notification. C7 (C-61): but the first one after the app starts does, for what
// an older version planned is still on the phone; and so does one that takes a reminder away (wishNotices.test.ts).
test('P6: reschedule runs only when alerts were raised, on a manual refresh, and once after the app starts', async () => {
  const { db } = makeTestDb();
  const calls: string[] = [];
  const d = deps(db, calls);
  const withR = { ...d, steps: { ...d.steps, reschedule: async () => { calls.push('reschedule'); } } };
  const app = createOrchestrator(withR);
  await app.runSync('open'); // the first run raises its alerts (and reschedules)
  calls.length = 0;
  await app.runSync('foreground'); // the second raises none
  expect(calls).not.toContain('reschedule');
  await app.runSync('manual');
  expect(calls).toContain('reschedule');
  const again = createOrchestrator(withR);
  calls.length = 0;
  await again.runSync('background'); // Android starts the app for its own task: nothing new, so the phone is left alone
  expect(calls).not.toContain('reschedule');
  await again.runSync('open');
  expect(calls).toContain('reschedule');
});

// The OS-notification reschedule can wait on the permission prompt: it never holds the sync.
test('reschedule is detached: a never-resolving one does not block the run', async () => {
  const { db } = makeTestDb();
  const d = deps(db, []);
  const hung = { ...d, steps: { ...d.steps, reschedule: () => new Promise<never>(() => {}) } };
  const s = await createOrchestrator(hung).runSync('manual');
  expect(s.steps.find((x) => x.name === 'reschedule')?.status).toBe('ok');
  expect(s.steps.map((x) => x.name)).toContain('backup');
});

test('a rejecting reschedule does not fail the run and is logged', async () => {
  const { db } = makeTestDb();
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => {});
  const d = deps(db, []);
  const bad = { ...d, steps: { ...d.steps, reschedule: async () => { throw new Error('nope'); } } };
  const s = await createOrchestrator(bad).runSync('manual');
  await new Promise((r) => setImmediate(r));
  expect(s.steps.every((x) => x.status !== 'error')).toBe(true);
  expect(warn).toHaveBeenCalledWith('notifications.reschedule failed', expect.stringContaining('nope'));
  warn.mockRestore();
});

// Deep review P5: the store catalogue is not rebuilt by a run that brought nothing.
test('P5: refineStores is skipped on a quiet open run, runs on manual', async () => {
  const { db } = makeTestDb();
  const calls: string[] = [];
  const d = deps(db, calls);
  const o = { ...d, steps: { ...d.steps, refineStores: async () => { calls.push('refine'); return {}; } } };
  await createOrchestrator(o).runSync('open');
  expect(calls).not.toContain('refine');
  await createOrchestrator(o).runSync('manual');
  expect(calls).toContain('refine');
});

// Agenda: the reconcile step runs after the share step and a fix counts as a changed alert (so the OS notifications follow).
test('the agenda alert reconcile step: its fixes count as alerts, a failing step does not stop the run', async () => {
  const { db } = makeTestDb();
  const withReconcile = (r: number | 'throw'): SyncDeps => ({ ...deps(db, []), steps: { ...deps(db, []).steps, reconcileAgenda: async () => { if (r === 'throw') throw new Error('boom'); return r; } } });
  expect((await createOrchestrator(withReconcile(2)).runSync('open')).changes?.alerts).toBeGreaterThanOrEqual(2);
  const failed = await createOrchestrator(withReconcile('throw')).runSync('open');
  expect(failed.steps.find((s) => s.name === 'agendaAlerts')?.status).toBe('error');
  expect(failed.steps.some((s) => s.name === 'alerts')).toBe(true);
});

test('alert rows closed with nothing raised still refresh the alerts, without counting or rescheduling', async () => {
  const { db } = makeTestDb();
  const calls: string[] = [];
  const seen: unknown[] = [];
  const d = deps(db, calls);
  const app = createOrchestrator({ ...d, invalidate: (c) => seen.push(c), steps: { ...d.steps, reschedule: async () => { calls.push('reschedule'); } } });
  await app.runSync('open');
  calls.length = seen.length = 0;
  const spy = jest.spyOn(alertStep, 'evaluateAlerts').mockImplementation(async (_db, _now, extras) => { extras?.onClosed?.(); return 0; });
  const s = await app.runSync('foreground');
  expect(s.changes).toMatchObject({ alerts: 0, alertsClosed: true });
  expect(seen).toHaveLength(1);
  expect(calls).not.toContain('reschedule');
  spy.mockRestore();
});

test('a question about a wish that post-processing raised refreshes the Inbox (C7, C-63)', async () => {
  const { db } = makeTestDb();
  const d = deps(db, []);
  const s = await createOrchestrator({ ...d, steps: { ...d.steps, postProcess: async () => ({ wishesAsked: 1 }) } }).runSync('open');
  expect(s.changes).toMatchObject({ alertsClosed: true });
});

// The only bank refuses the session (or the phone is offline): no balance arrives, but Today and Sources read the
// connection's status and last update, so both refresh. The Inbox alert alone would leave the banner missing.
const oneBank = async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  await db.update(bankConnections).set({ status: 'revoked' }).where(eq(bankConnections.id, 2));
  return db;
};
const failing = (e: Error): BankAggregator => ({ ...client, transactions: async () => { throw e; } });
const rootsAfter = async (db: SyncDeps['db'], bank: BankAggregator) => {
  const roots: unknown[] = [];
  const queries = { invalidateQueries: async (f?: { queryKey?: readonly unknown[] }) => { roots.push(f?.queryKey?.[0]); } };
  const s = await createOrchestrator({ ...deps(db, [], { bank }), invalidate: (c) => { void invalidateForSync(queries, c); } }).runSync('manual');
  return { s, roots };
};

test('a 401 on the only bank refreshes Today and Sources', async () => {
  const db = await oneBank();
  const { s, roots } = await rootsAfter(db, failing(new BankAuthError()));
  expect(s.steps.find((x) => x.name === 'bank')?.status).toBe('error');
  expect((await db.select().from(bankConnections).where(eq(bankConnections.id, 1)))[0].status).toBe('expired');
  expect(roots).toEqual(expect.arrayContaining(['today', 'settingsSnapshot']));
});

test('an offline sync refreshes once per run and starts no other', async () => {
  const db = await oneBank();
  const offline = failing(new BankNetworkError());
  let invalidations = 0;
  const o = createOrchestrator({ ...deps(db, [], { bank: offline }), invalidate: () => { invalidations++; } });
  const s = await o.runSync('manual');
  expect(s.changes).toMatchObject({ accounts: true, lastSync: false });
  expect([invalidations, o.isRunning()]).toEqual([1, false]);
});

// C10 final review: an invoice moves a fixed cost, a refund a receipt, its bank row and a pay-later debt; both leave a line in the Inbox.
test('the change summary: a mail that only brought an invoice or a refund', async () => {
  const { db } = makeTestDb();
  const withMail = (r: object): SyncDeps => ({ ...deps(db, []), steps: { ...deps(db, []).steps, syncMail: async () => ({ stored: 0, matched: 0, tasks: 0, refunds: 0, invoices: 0, ...r }) } });
  const changes = async (r: object) => (await createOrchestrator(withMail(r)).runSync('open')).changes!;
  expect(await changes({})).toMatchObject({ plan: false, alertsClosed: false, receipts: 0, transactions: 0, mail: false });
  const roots = async (r: object) => { const seen: string[] = []; await invalidateForSync({ invalidateQueries: async (f: { queryKey: string[] }) => { seen.push(f.queryKey[0]); } } as never, { ...(await changes(r)), lastSync: false }); return seen; };
  const invoice = await roots({ invoices: 1 });
  expect(invoice).toEqual(expect.arrayContaining(['today', 'plan', 'fixed', 'fixedDetail', 'budgets', 'inbox', 'inboxUnread']));
  expect(invoice).not.toContain('receipt');
  expect(await roots({ refunds: 1 })).toEqual(expect.arrayContaining(['today', 'plan', 'liabilities', 'transactions', 'receipt', 'category', 'stores', 'inbox', 'inboxUnread']));
});

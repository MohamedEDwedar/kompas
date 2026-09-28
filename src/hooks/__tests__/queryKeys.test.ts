import fs from 'node:fs';
import path from 'node:path';
import { invalidate, invalidateForSync, QUERY_READS, qk, rootsReading, WRITE_AREAS } from '../queryKeys';
import { noChanges } from '@/services/sync/SyncOrchestrator';

// Performance A: one registry of query keys; writes refresh what they changed, not every cached query.
const SRC = path.resolve(__dirname, '../..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return e.name === '__tests__' ? [] : files(p);
  return /\.tsx?$/.test(e.name) ? [p] : [];
});
const sources = [...files(SRC), ...files(path.resolve(SRC, '../app'))].map((f) => ({ f, s: fs.readFileSync(f, 'utf8') }));

test('every query key starts with a registered root (qk.*), never a string literal', () => {
  const literal = sources.filter(({ s }) => /queryKey:\s*\[\s*['"`]/.test(s) || /QUERY_KEY\s*=\s*\[\s*['"`]/.test(s)).map(({ f }) => path.relative(SRC, f));
  expect(literal).toEqual([]);
  const used = new Set(sources.flatMap(({ s }) => [...s.matchAll(/\[qk\.(\w+)/g)].map((m) => m[1])));
  for (const root of used) expect(Object.keys(QUERY_READS)).toContain(root);
});

test('no write refreshes every query: the bare invalidateQueries() is gone outside the registry', () => {
  const bare = sources.filter(({ f, s }) => !f.endsWith('queryKeys.ts') && /invalidateQueries\(\s*\)/.test(s)).map(({ f }) => path.relative(SRC, f));
  expect(bare).toEqual([]);
});

test('a write refreshes the roots that read what it changed', async () => {
  const keys: unknown[] = [];
  const client = { invalidateQueries: async (f?: { queryKey?: readonly unknown[] }) => { keys.push(f?.queryKey?.[0]); } };
  await invalidate(client, 'acknowledgeAlert', [qk.inbox]);
  expect(keys.sort()).toEqual(['contracts', 'diagnosticsNotifications', 'inboxUnread', 'plan'].sort());
  keys.length = 0;
  await invalidate(client, 'clearReview');
  expect(keys.sort()).toEqual(['review', 'today', 'transaction', 'transactionSummary', 'transactions'].sort());
  // A write to the transactions also reaches the screens that show their review flags.
  expect(rootsReading(['transactions'])).toEqual(expect.arrayContaining(['transactionSummary', 'insights', 'movers', 'budgets']));
  for (const kind of Object.keys(WRITE_AREAS)) expect(rootsReading(WRITE_AREAS[kind as keyof typeof WRITE_AREAS]).length).toBeGreaterThan(0);
});

test('after a sync: what changed, Today alone for a new sync time, nothing for nothing', async () => {
  const keys: unknown[] = [];
  const client = { invalidateQueries: async (f?: { queryKey?: readonly unknown[] }) => { keys.push(f?.queryKey?.[0]); } };
  await invalidateForSync(client, noChanges());
  expect(keys).toEqual([]);
  await invalidateForSync(client, { ...noChanges(), lastSync: true });
  expect(keys).toEqual(['today']);
  keys.length = 0;
  await invalidateForSync(client, { ...noChanges(), tasks: 2 });
  expect(keys.sort()).toEqual(['tasks', 'tasksDone', 'tasksOpenCount']);
});

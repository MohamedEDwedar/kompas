import { makeTestDb } from '@/data/__tests__/testDb';
import { beginSyncRun, classify, endSyncRun, type ChoiceQuestion, type ClassifyRequest } from '@/integrations/classifier';
import { createOrchestrator } from '@/services/sync/SyncOrchestrator';
import { failingClassifierFetch } from '../testing';

// The pause after an unreachable classifier holds back calls made inside a sync run only.
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async () => 'ts-key') }));
const QUESTIONS = { store: { kind: 'choice', prompt: 'Which?', options: { a: 'A', none: 'None' } } satisfies ChoiceQuestion };
const REQ: ClassifyRequest<typeof QUESTIONS> = { task: 'storeMatch', promptVersion: 'storeMatch@v1', state: { x: 'y' }, questions: QUESTIONS };
const down = () => jest.fn(failingClassifierFetch('network'));
const tryCall = async (db: ReturnType<typeof makeTestDb>['db'], f: typeof fetch) => { await classify(db, REQ, { fetch: f }).catch(() => undefined); };

afterEach(() => { endSyncRun(); endSyncRun(); beginSyncRun(true); endSyncRun(); });

test('a run that throws after it began still ends: a call outside any run goes out', async () => {
  const { db } = makeTestDb();
  const orch = createOrchestrator({
    db, now: () => new Date('2026-10-04T10:00:00Z'), bankAggregator: async () => null,
    steps: { rolloverCyclesIfNeeded: async () => ({}), postProcess: async () => ({}), maybeBackup: async () => 'skipped' },
    invalidate: () => { throw new Error('boom'); }, // called outside the step wrapper, at the very end
  });
  const f1 = down();
  beginSyncRun(false); await tryCall(db, f1); endSyncRun(); // trips the pause inside a run
  await orch.runSync('open').catch(() => undefined);
  const f2 = down();
  await tryCall(db, f2);
  expect(f2).toHaveBeenCalled();
});

test('two overlapping runs: the first to end does not lift the pause for the second', async () => {
  const { db } = makeTestDb();
  beginSyncRun(false);
  beginSyncRun(false);
  await tryCall(db, down()); // trips the pause
  endSyncRun(); // the first run ends; the second is still running
  const f = down();
  await tryCall(db, f);
  expect(f).not.toHaveBeenCalled();
  endSyncRun();
  const g = down();
  await tryCall(db, g);
  expect(g).toHaveBeenCalled();
});

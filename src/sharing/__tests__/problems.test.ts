import { makeTestDb } from '@/data/__tests__/testDb';
import { memoryCarrier } from '../carriers/memory';
import { CarrierAuthRequired, CarrierFolderGone, CarrierUnavailable, type Carrier } from '../carriers/types';
import { createHousehold } from '../household';
import { clearProblem, noteProblem, readProblems } from '../problems';
import { runShareSync } from '../sync';
import { NOW } from '../testHelpers';

// What Settings → Sharing shows as a problem comes from here: a file that could not be opened, a carrier that needs the
// owner. A phone offline is not one (changes wait and nothing is lost).
const mockStore = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({
  get: async (k: string) => mockStore.get(k) ?? null,
  set: async (k: string, v: string) => { mockStore.set(k, v); },
  delete: async (k: string) => { mockStore.delete(k); },
}) }));

const failing = (err: Error): Carrier => ({ ...memoryCarrier('drive'), async list() { throw err; } });

test('nothing is wrong at the start', async () => {
  expect(await readProblems(makeTestDb().db)).toEqual({ file: false, carrier: null });
});

test('a file that could not be opened is noted, and cleared by the next one that opened', async () => {
  const { db } = makeTestDb();
  await noteProblem(db, { file: true });
  expect(await readProblems(db)).toEqual({ file: true, carrier: null });
  await clearProblem(db, 'file');
  expect(await readProblems(db)).toEqual({ file: false, carrier: null });
});

test('a sync that needs sign-in or lost its folder notes the carrier; a good sync clears it; being offline notes nothing', async () => {
  const { db } = makeTestDb();
  await createHousehold(db, 'Home', 'Sam', NOW);
  expect(await runShareSync(db, failing(new CarrierAuthRequired()), NOW)).toMatchObject({ error: 'auth' });
  expect(await readProblems(db)).toEqual({ file: false, carrier: { id: 'drive', error: 'auth' } });
  expect(await runShareSync(db, failing(new CarrierFolderGone()), NOW)).toMatchObject({ error: 'folder-gone' });
  expect((await readProblems(db)).carrier).toEqual({ id: 'drive', error: 'folder-gone' });
  expect(await runShareSync(db, memoryCarrier('drive'), NOW)).not.toHaveProperty('error');
  expect((await readProblems(db)).carrier).toBeNull();
  await runShareSync(db, failing(new CarrierAuthRequired()), NOW);
  expect(await runShareSync(db, failing(new CarrierUnavailable()), NOW)).toMatchObject({ error: 'unavailable' });
  expect((await readProblems(db)).carrier).toEqual({ id: 'drive', error: 'auth' }); // offline does not hide it or replace it
});

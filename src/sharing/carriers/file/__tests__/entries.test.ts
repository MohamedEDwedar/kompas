import { makeTestDb } from '@/data/__tests__/testDb';
import { queueEntry, queuedFrames } from '../entries';

const T0 = new Date('2026-10-04T10:00:00.000Z');
const later = (days: number) => new Date(T0.getTime() + days * 86_400_000);
const names = async (db: ReturnType<typeof makeTestDb>['db'], now: Date) => (await queuedFrames(db, now)).map((f) => JSON.parse(new TextDecoder().decode(f)).n);
const data = new Uint8Array([1]);

test('C7: a queued rotated key outlives the week that expires join/invite entries, until a newer generation supersedes it', async () => {
  const { db } = makeTestDb();
  await queueEntry(db, 'pair-key-h-m-2', data, T0);
  await queueEntry(db, 'pair-join-h-m', data, T0);
  expect(await names(db, later(14))).toEqual(['pair-key-h-m-2']); // the join message is stale, the key is not
  await queueEntry(db, 'pair-key-h-m-3', data, later(14));
  expect(await names(db, later(15))).toEqual(['pair-key-h-m-3']); // generation 3 replaces 2
  await queueEntry(db, 'pair-key-h-other-2', data, later(15));
  expect((await names(db, later(16))).sort()).toEqual(['pair-key-h-m-3', 'pair-key-h-other-2']); // another member's key is untouched
});

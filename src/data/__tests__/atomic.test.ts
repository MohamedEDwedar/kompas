import { makeTestDb } from './testDb';
import { atomic, registerTxControl } from '../atomic';

// atomic() goes through the driver's own transaction control when one is registered (native expo-sqlite, whose
// prepared statements reject BEGIN), and never through db.run there.
test('a driver that cannot prepare BEGIN is driven through its exec path, serialised, with a rollback on failure', async () => {
  const calls: string[] = [];
  const db = { run: () => { throw new Error('cannot prepare BEGIN'); } } as never;
  registerTxControl(db, { begin: async () => { calls.push('begin'); }, commit: async () => { calls.push('commit'); }, rollback: async () => { calls.push('rollback'); } });
  const a = atomic(db, async () => { calls.push('a1'); await new Promise((r) => setTimeout(r, 5)); calls.push('a2'); return 1; });
  const b = atomic(db, async () => { calls.push('b'); throw new Error('boom'); });
  expect(await a).toBe(1);
  await expect(b).rejects.toThrow('boom');
  expect(calls).toEqual(['begin', 'a1', 'a2', 'commit', 'begin', 'b', 'rollback']);
});

test('without a registered control (web, tests) BEGIN/COMMIT run through db.run', async () => {
  const { db } = makeTestDb();
  expect(await atomic(db, async () => 'ok')).toBe('ok');
});

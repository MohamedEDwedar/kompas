import { sql } from 'drizzle-orm';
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

// On the SQLite of the phone (sqliteVersion.test.ts): a write that a constraint refuses takes the ones before it along, and the next transaction can begin.
test('a refused write rolls back the writes before it', async () => {
  const { raw, db } = makeTestDb();
  const keys = () => raw.prepare("select key from settings where key like 'a.%' order by key").pluck().all();
  await db.run(sql`insert into settings (key, value, updated_at) values ('a.1', '1', 't')`);
  await expect(atomic(db, async () => {
    await db.run(sql`delete from settings where key = 'a.1'`);
    await db.run(sql`insert into settings (key, value, updated_at) values ('a.2', '2', 't')`);
    await db.run(sql`insert into settings (key, value, updated_at) values ('a.2', '2', 't')`);
  })).rejects.toBeDefined();
  expect([keys(), raw.inTransaction]).toEqual([['a.1'], false]);
  await atomic(db, async () => { await db.run(sql`insert into settings (key, value, updated_at) values ('a.3', '3', 't')`); });
  expect(keys()).toEqual(['a.1', 'a.3']);
});

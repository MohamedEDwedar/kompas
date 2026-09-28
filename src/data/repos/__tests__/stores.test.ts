import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { makeTestDb } from '@/data/__tests__/testDb';
import migrations from '@/data/migrations/migrations';
import { schema } from '@/data/schema';
import type { Db } from '@/data/db';
import { aliasesOf, decidePair, pairDecision, recordVariant, removeAlias, resolveStore, resolveStores, setAlias, variantsOfStore } from '../stores';

// Winkels Task 1 (spec §2.1): store identity — aliases (one hop), every spelling seen, judged pairs.
const NOW = new Date('2026-09-27T10:00:00Z');
const fresh = () => makeTestDb().db;

test('resolveStore returns the key itself without an alias, and the target with one', async () => {
  const db = fresh();
  expect(await resolveStore(db, 'name:AH TO GO')).toBe('name:AH TO GO');
  expect(await setAlias(db, 'name:AH TO GO', 'name:ALBERT HEIJN', 'link', null, NOW)).toBe(true);
  expect(await resolveStore(db, 'name:AH TO GO')).toBe('name:ALBERT HEIJN');
  const m = await resolveStores(db, ['name:AH TO GO', 'name:ALBERT HEIJN', 'name:LIDL']);
  expect([...m]).toEqual([['name:AH TO GO', 'name:ALBERT HEIJN'], ['name:ALBERT HEIJN', 'name:ALBERT HEIJN'], ['name:LIDL', 'name:LIDL']]);
});

test('setAlias(b→a) then setAlias(a→c) re-points b to c: aliases never chain', async () => {
  const db = fresh();
  await setAlias(db, 'b', 'a', 'ai', 0.9, NOW);
  await setAlias(db, 'a', 'c', 'ai', 0.9, NOW);
  expect(await resolveStore(db, 'b')).toBe('c');
  expect(await resolveStore(db, 'a')).toBe('c');
  expect((await aliasesOf(db, 'c')).map((r) => r.aliasKey).sort()).toEqual(['a', 'b']);
  expect(await aliasesOf(db, 'a')).toEqual([]);
});

test('an alias to a key that is itself an alias points at that key\'s store', async () => {
  const db = fresh();
  await setAlias(db, 'b', 'a', 'link', null, NOW);
  await setAlias(db, 'x', 'b', 'link', null, NOW);
  expect(await resolveStore(db, 'x')).toBe('a');
});

test('setAlias(x→x) is a no-op, and so is joining a store to one of its own aliases', async () => {
  const db = fresh();
  expect(await setAlias(db, 'x', 'x', 'manual', null, NOW)).toBe(false);
  expect(await aliasesOf(db, 'x')).toEqual([]);
  await setAlias(db, 'b', 'a', 'ai', 0.9, NOW);
  expect(await setAlias(db, 'a', 'b', 'ai', 0.9, NOW)).toBe(false);
  expect(await resolveStore(db, 'a')).toBe('a');
  expect(await resolveStore(db, 'b')).toBe('a');
});

test('a manual alias blocks a later link or ai write; a manual write replaces an ai one', async () => {
  const db = fresh();
  await setAlias(db, 'b', 'a', 'manual', null, NOW);
  expect(await setAlias(db, 'b', 'c', 'link', null, NOW)).toBe(false);
  expect(await setAlias(db, 'b', 'c', 'ai', 0.95, NOW)).toBe(false);
  expect(await resolveStore(db, 'b')).toBe('a');

  await setAlias(db, 'y', 'x', 'ai', 0.85, NOW);
  expect(await setAlias(db, 'y', 'z', 'manual', null, NOW)).toBe(true);
  expect(await resolveStore(db, 'y')).toBe('z');
  expect(await aliasesOf(db, 'z')).toEqual([{ aliasKey: 'y', source: 'manual', confidence: null }]);
});

test('a manual "not the same" pair blocks a link or ai alias between the two, but not a manual one', async () => {
  const db = fresh();
  await decidePair(db, 'a', 'b', false, 'manual', NOW);
  expect(await setAlias(db, 'b', 'a', 'ai', 0.99, NOW)).toBe(false);
  expect(await setAlias(db, 'b', 'a', 'link', null, NOW)).toBe(false);
  expect(await resolveStore(db, 'b')).toBe('b');
  expect(await setAlias(db, 'b', 'a', 'manual', null, NOW)).toBe(true);
});

test('removeAlias makes the key its own store again', async () => {
  const db = fresh();
  await setAlias(db, 'b', 'a', 'ai', 0.9, NOW);
  await removeAlias(db, 'b');
  expect(await resolveStore(db, 'b')).toBe('b');
});

test('a manual decidePair is answered; an ai decision keeps its confidence', async () => {
  const db = fresh();
  await decidePair(db, 'a', 'b', true, 'ai', NOW, 0.64);
  expect(await pairDecision(db, 'a', 'b')).toEqual({ same: true, source: 'ai', confidence: 0.64, answered: false });
  await decidePair(db, 'a', 'b', false, 'manual', NOW);
  expect(await pairDecision(db, 'a', 'b')).toEqual({ same: false, source: 'manual', confidence: null, answered: true });
});

test('decidePair(b, a) is stored as (a, b)', async () => {
  const { db, raw } = makeTestDb();
  await decidePair(db, 'name:ZZ', 'name:AA', true, 'ai', NOW, 0.9);
  expect(raw.prepare('SELECT a_key, b_key FROM store_pair_decisions').all()).toEqual([{ a_key: 'name:AA', b_key: 'name:ZZ' }]);
  expect(await pairDecision(db, 'name:AA', 'name:ZZ')).toMatchObject({ same: true });
  expect(await pairDecision(db, 'name:ZZ', 'name:AA')).toMatchObject({ same: true });
  expect(await pairDecision(db, 'name:AA', 'name:BB')).toBeNull();
});

test('an ai decision does not overwrite a manual one', async () => {
  const db = fresh();
  await decidePair(db, 'a', 'b', false, 'manual', NOW);
  await decidePair(db, 'b', 'a', true, 'ai', NOW, 0.95);
  expect(await pairDecision(db, 'a', 'b')).toEqual({ same: false, source: 'manual', confidence: null, answered: true });
});

test('recordVariant twice with the same triple counts 2, keeps the first firstSeen and the latest lastSeen', async () => {
  const db = fresh();
  await recordVariant(db, 'name:LIDL', 'LIDL 1234 VEGHEL', 'bank', '2026-09-10');
  await recordVariant(db, 'name:LIDL', 'LIDL 1234 VEGHEL', 'bank', '2026-09-24');
  await recordVariant(db, 'name:LIDL', 'LIDL 1234 VEGHEL', 'bank', '2026-09-01'); // an older row imported later
  await recordVariant(db, 'name:LIDL', 'Lidl', 'app', '2026-09-24');
  const v = await variantsOfStore(db, 'name:LIDL');
  expect(v).toHaveLength(2);
  expect(v.find((x) => x.source === 'bank')).toEqual({ aliasKey: 'name:LIDL', rawName: 'LIDL 1234 VEGHEL', source: 'bank', firstSeen: '2026-09-01', lastSeen: '2026-09-24', seenCount: 3 });
});

test('variantsOfStore includes the aliases\' variants, also when asked by an alias key', async () => {
  const db = fresh();
  await recordVariant(db, 'name:ALBERT HEIJN', 'ALBERT HEIJN 1427', 'bank', '2026-09-20');
  await recordVariant(db, 'name:AH TO GO', 'AH to go', 'app', '2026-09-21');
  await recordVariant(db, 'name:JUMBO', 'Jumbo', 'app', '2026-09-21');
  await setAlias(db, 'name:AH TO GO', 'name:ALBERT HEIJN', 'link', null, NOW);
  const names = (await variantsOfStore(db, 'name:ALBERT HEIJN')).map((v) => v.rawName).sort();
  expect(names).toEqual(['AH to go', 'ALBERT HEIJN 1427']);
  expect((await variantsOfStore(db, 'name:AH TO GO')).map((v) => v.rawName).sort()).toEqual(names);
});

// The migration adds the three tables to an empty database and to one already at the previous migration.
const bundle = migrations.migrations as Record<string, string>;
const entries = migrations.journal.entries;
const apply = (raw: Database.Database, upTo: number) => {
  for (const e of entries.filter((x) => x.idx <= upTo)) for (const stmt of bundle[`m${String(e.idx).padStart(4, '0')}`].split('--> statement-breakpoint')) raw.exec(stmt);
};
const storeTables = (raw: Database.Database) =>
  (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('merchant_aliases', 'store_variants', 'store_pair_decisions') ORDER BY name").all() as { name: string }[]).map((r) => r.name);

test('the migration applies on an empty database and on one at the previous migration', async () => {
  const { raw } = makeTestDb();
  expect(storeTables(raw)).toEqual(['merchant_aliases', 'store_pair_decisions', 'store_variants']);

  // The Winkels migration (0020), not simply the last one: later migrations follow it.
  const last = entries.find((e) => e.tag.startsWith('0020_'))!.idx;
  const old = new Database(':memory:');
  old.pragma('foreign_keys = ON');
  apply(old, last - 1);
  expect(storeTables(old)).toEqual([]);
  old.exec("INSERT INTO settings (key, value, updated_at) VALUES ('payday', '24', 't')");
  for (const stmt of bundle[`m${String(last).padStart(4, '0')}`].split('--> statement-breakpoint')) old.exec(stmt);
  expect(storeTables(old)).toEqual(['merchant_aliases', 'store_pair_decisions', 'store_variants']);
  const db = drizzle(old, { schema }) as unknown as Db;
  await setAlias(db, 'b', 'a', 'manual', null, NOW);
  expect(await resolveStore(db, 'b')).toBe('a');
  // The pair order is enforced by the table too.
  expect(() => old.exec("INSERT INTO store_pair_decisions (a_key, b_key, same, source, answered, created_at) VALUES ('z', 'a', 1, 'ai', 0, 't')")).toThrow();
});

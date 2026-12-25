import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { privateNames } from '@/data/repos/privateNames';
import { setSetting } from '@/data/repos/settings';
import { settings, shareMembers } from '@/data/schema';
import { permission, prepare } from '@/integrations/translate';
import { applyMemberFields, renameMe } from '@/sharing/members';
import { addMember, clearHousehold, createHouseholdRow, getHousehold } from '@/sharing/repo';
import { editMember } from '@/sharing/settings';
import { installLegacyPorts, type LegacyPlatform } from '@/test-utils/legacyBackupPorts';
import { exportBackup, restoreBackup, setPassphrase } from '../BackupService';

// The names that never leave the phone in a text to be translated outlive the household (S-24): the key of the translation
// service stays in the keystore, so a name that is forgotten would go out with the next text.
const folder = new Map<string, Uint8Array>();
const secrets = new Map<string, string>();
let live: Database.Database;
const platform: LegacyPlatform = {
  serializeDb: async () => new Uint8Array(live.serialize()),
  scrubDb: async (b) => b,
  // The live connection ends up holding the backup's rows.
  replaceDb: async (b) => {
    const from = new Database(Buffer.from(b));
    for (const table of ['settings', 'share_household', 'share_members']) {
      live.exec(`DELETE FROM ${table}`);
      for (const r of from.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[]) live.prepare(`INSERT INTO ${table} (${Object.keys(r).join()}) VALUES (${Object.keys(r).map((k) => `@${k}`).join()})`).run(r);
    }
  },
  pickFolder: async () => 'content://x',
  listFolder: () => [],
  writeFile: (_f, name, b) => { folder.set(name, b); return `mem://${name}`; },
  readFile: async (uri) => folder.get(uri.replace('mem://', ''))!,
  deleteFile: () => undefined,
  readReceipts: async () => [],
  writeReceipts: () => undefined,
  getSecret: async (k) => secrets.get(k) ?? null,
  setSecret: async (k, v) => { if (v) secrets.set(k, v); else secrets.delete(k); },
  reload: async () => undefined,
};
beforeAll(() => installLegacyPorts(platform));
jest.setTimeout(30_000);

test('renaming, restoring and leaving keep every name', async () => {
  const { raw, db } = makeTestDb();
  live = raw;
  const NOW = new Date('2026-10-10T09:00:00Z');
  await setSetting(db, 'backup.folderUri', 'content://x');
  await setPassphrase(db, 'pw', true);
  await createHouseholdRow(db, { name: 'Home', myMemberId: 'me', now: NOW });
  const C = 'c'.repeat(32); // a received change is only read for a real member id
  const member = (id: string, name: string) => ({ id, name, color: 'c1', publicKey: 'k', joinedAt: 't' });
  for (const m of [member('me', 'Noor'), member('b', 'Emre'), member(C, 'Fatma')]) await addMember(db, m);
  await setSetting(db, 'translate.names', ['Karin Bloemen']);

  // three ways to a new name, and a member who joins again under another one
  await renameMe(db, 'Noor de Wit', NOW);
  await editMember(db, { id: 'b', name: 'Emir', color: 'c1', me: false }, NOW);
  await applyMemberFields(db, C, { name: 'Fatima' }, NOW);
  await addMember(db, member(C, 'Fatoum'));
  const renamed = ['Emir', 'Emre', 'Fatima', 'Fatma', 'Fatoum', 'Karin Bloemen', 'Noor', 'Noor de Wit'];
  expect((await privateNames(db))!.sort()).toEqual(renamed);

  // a backup of now, put back when more names are known
  const backup = await exportBackup(db, { includeImages: false, now: NOW });
  await addMember(db, member('d', 'Yusuf'));
  await setSetting(db, 'translate.names', ['Karin Bloemen', 'Zofia', 'Noor', 'Emre', 'Fatma', 'Fatima']);
  await restoreBackup(db, backup.uri, 'pw');
  expect(await getHousehold(db)).toBeNull();
  expect(await db.select().from(shareMembers)).toEqual([]);
  const all = [...renamed, 'Yusuf', 'Zofia'].sort();
  expect((await privateNames(db))!.sort()).toEqual(all);

  // a new household, and leaving it
  await createHouseholdRow(db, { name: 'Home', myMemberId: 'me', now: NOW });
  await addMember(db, member('me', 'Noor'));
  await addMember(db, member('e', 'Lina'));
  await db.update(shareMembers).set({ removedAt: 't' }).where(eq(shareMembers.id, 'e'));
  await clearHousehold(db);
  expect((await privateNames(db))!.sort()).toEqual([...all, 'Lina'].sort());

  expect(prepare('order_line', 'mok lina', (await privateNames(db))!).sendable).toBe(false);

  // S-32: a list nobody can read stops none of these. It stays as it is, so nothing is sent until there is a whole one again.
  const damaged = '["Noor","Emr';
  await db.update(settings).set({ value: damaged }).where(eq(settings.key, 'translate.names'));
  await createHouseholdRow(db, { name: 'Home', myMemberId: 'me', now: NOW });
  await addMember(db, member('me', 'Noor'));
  await renameMe(db, 'Noor B', NOW);
  await clearHousehold(db);
  expect((await db.select().from(settings).where(eq(settings.key, 'translate.names'))).map((r) => r.value)).toEqual([damaged]);
  expect(await privateNames(db)).toBeNull();
  // The list of a backup is a whole one; who is in the household of this phone is added to it.
  await createHouseholdRow(db, { name: 'Home', myMemberId: 'me', now: NOW });
  await addMember(db, member('h', 'Zehra'));
  await restoreBackup(db, backup.uri, 'pw');
  expect((await privateNames(db))!.sort()).toEqual([...renamed, 'Zehra'].sort());
});

/** What is stored of the translation of incoming texts, but for the names. */
const ofTranslation = async (db: ReturnType<typeof makeTestDb>['db']) =>
  Object.fromEntries((await db.select().from(settings)).filter((s) => s.key.startsWith('translate.') && s.key !== 'translate.names').map((s) => [s.key, JSON.parse(s.value)]));
async function restored(before: Record<string, unknown>, here: Record<string, unknown>) {
  const { raw, db } = makeTestDb();
  live = raw;
  await setSetting(db, 'backup.folderUri', 'content://x');
  await setPassphrase(db, 'pw', true);
  for (const [k, v] of Object.entries(before)) await setSetting(db, k, v);
  const backup = await exportBackup(db, { includeImages: false, now: new Date('2026-10-10T09:00:00Z') });
  for (const k of Object.keys(before)) await db.delete(settings).where(eq(settings.key, k));
  for (const [k, v] of Object.entries(here)) await setSetting(db, k, v);
  await restoreBackup(db, backup.uri, 'pw');
  return db;
}
const ON = { 'translate.mode': 'mine', 'translate.engine': 'model', 'translate.consent': 'deepseek|https://api.deepseek.com/v1' };
const DEEPSEEK = { providerId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'm' };

// S-41, S-59: what is said here about who may translate, about the keys and about what was sent is this phone's own.
test.each<[what: string, before: Record<string, unknown>, here: Record<string, unknown>]>([
  ['a backup that says "on" turns nothing on where nothing was said', ON, {}],
  ['nor where it is off', ON, { 'translate.mode': 'original', 'translate.keyState': 'refused' }],
  ['a backup from before it does not turn it off here', {}, ON],
  ['nor one that says "As received"', { 'translate.mode': 'original' }, ON],
  ['Google, chosen in the backup, is not chosen here', { ...ON, 'translate.engine': 'google', 'translate.keyState': 'works' }, ON],
  ['a key that works here is not refused because it once was', { 'translate.keyState': 'refused' }, { 'translate.keyState': 'works' }],
  ['a key no test worked with here does not count as one because another did', { 'translate.keyState': 'works' }, { 'translate.keyState': 'new' }],
  ['nor does one of a phone that says nothing of it', { 'translate.keyState': 'works' }, {}],
  ['a model that was refused here still is', { ...ON, 'translate.modelState': { who: 'a', state: 'works', status: null } }, { ...ON, 'translate.modelState': { who: 'a', state: 'refused', status: 401 } }],
  ['what was sent this month stays counted', { 'translate.modelChars.2026-10': 10, 'translate.chars.2026-10': 20 }, { 'translate.modelChars.2026-10': 4000 }],
  ['a phone that never translated has nothing of it', {}, {}],
])('restoring: %s', async (_what, before, here) => {
  expect(await ofTranslation(await restored(before, here))).toEqual(here);
});
test('S-60: a backup that brings another model, or none, does not take the yes with it', async () => {
  const same = { 'ai.default': DEEPSEEK };
  expect(await permission(await restored(same, { ...same, ...ON }))).toBe('on');
  expect(await permission(await restored({ 'ai.default': { providerId: 'custom', baseUrl: 'https://example.org/v1', model: 'm' } }, { ...same, ...ON }))).toBe('ask');
  expect(await permission(await restored({}, { ...same, ...ON }))).toBe('as-received');
});

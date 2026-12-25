import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { setUserTranslation, translationStore, type NewTranslation } from '@/data/repos/textTranslations';
import { settings, shareMembers } from '@/data/schema';
import type { FlowItem } from '@/integrations/translate';
import { readShown, type ReadItem } from '../read';

// What a page shows for a received text. Reading asks nobody anything: no key and no fetch here. Every name is made up.
const NOW = new Date('2026-10-10T09:00:00Z');
const RAW = 'Huur van september 12-09-2026';
const bank = (raw: string, known: string[] = [], key = 1): ReadItem => ({ key, raw, item: { kind: 'tx_text', raw, known, person: false } });
const line = (raw: string, key = 1): ReadItem => ({ key, raw, item: { kind: 'order_line', raw, known: [] } as FlowItem });
const stored = (over: Partial<NewTranslation> = {}): NewTranslation => ({ kind: 'tx_text', source: 'Huur van september ⟦1⟧', sourceLang: 'nl', lang: 'en', text: 'Rent for September ⟦1⟧', origin: 'machine', checked: 'ok', leftBy: null, ...over });
async function world(...rows: NewTranslation[]) {
  const made = makeTestDb();
  await setSetting(made.db, 'translate.mode', 'mine'); // the owner turned it on
  await translationStore(made.db).add(rows, NOW);
  return made;
}

test('a translated text shows with the values of this occurrence, and what was received beside it', async () => {
  const { db } = await world(stored());
  const r = await readShown(db, [bank(RAW), bank('Huur van september 12-10-2026', [], 2)], 'en');
  expect(r).toEqual({ missing: [], shown: {
    1: { text: 'Rent for September 12-09-2026', original: RAW, by: 'google' },
    2: { text: 'Rent for September 12-10-2026', original: 'Huur van september 12-10-2026', by: 'google' },
  } });
});
test('it is found with the names it was masked with: the household’s, the owner’s list and who was paid', async () => {
  const { db } = await world(...['september', 'oktober', 'november'].map((m) => stored({ source: `huur ⟦1⟧ ${m}`, text: `rent ⟦1⟧ ${m}` })));
  await db.insert(shareMembers).values({ id: 'a', name: 'Noor', color: 'c1', publicKey: 'k', joinedAt: 't' });
  await setSetting(db, 'translate.names', ['Emre Kaya']);
  const r = await readShown(db, [bank('huur noor september'), bank('huur kaya oktober', [], 2), bank('huur mees november', ['Mees de Boer'], 3)], 'en');
  expect(Object.values(r.shown).map((s) => [s.text, s.by])).toEqual([['rent noor september', 'google'], ['rent kaya oktober', 'google'], ['rent mees november', 'google']]);
});
test('nothing stored: the received text, named as missing; the word list helps meanwhile, with what was received beside it', async () => {
  const { db } = await world();
  const contribution = bank('Maandelijkse bijdrage sportschool', [], 2);
  const r = await readShown(db, [bank('Boodschappen 12-09-2026'), contribution], 'en');
  expect(r.shown).toEqual({ 1: { text: 'Groceries 12-09-2026', original: 'Boodschappen 12-09-2026', by: null }, 2: { text: contribution.raw, original: null, by: null } });
  expect(r.missing.map((m) => m.key)).toEqual([1, 2]);
});
test('never missing: what the word list has as a whole, what may not be offered, what says nothing, and a Dutch bank text in the Dutch app', async () => {
  const { db } = await world();
  const r = await readShown(db, [bank('Boodschappen'), { key: 2, raw: 'Boodschappen lisa', item: null }, bank('€ 12,50', [], 3)], 'en');
  expect(r.missing).toEqual([]);
  expect(r.shown[1]).toEqual({ text: 'Groceries', original: 'Boodschappen', by: null });
  expect((await readShown(db, [bank(RAW)], 'nl'))).toEqual({ missing: [], shown: { 1: { text: RAW, original: null, by: null } } });
});
test('a text that was in the language already, and one nobody could translate, show as received and are not asked again', async () => {
  const { db } = await world(stored({ source: 'Black coat', kind: 'order_line', text: 'Black coat', origin: 'same' }), stored({ source: 'Zwarte jas', kind: 'order_line', text: 'Zwarte jas', origin: 'none' }));
  expect(await readShown(db, [line('Black coat'), line('Zwarte jas', 2)], 'en')).toEqual({ missing: [], shown: { 1: { text: 'Black coat', original: null, by: null }, 2: { text: 'Zwarte jas', original: null, by: null } } });
});
test('whose words: Google’s also when the model improved them, the model’s alone when Google had no part, the owner’s own', async () => {
  const { db } = await world(stored({ source: 'huur oktober', text: 'rent October', origin: 'ai', checked: 'polished' }), stored({ source: 'huur november', text: 'rent November', origin: 'ai', checked: 'ok', sourceLang: null }), stored());
  await setUserTranslation(db, { kind: 'tx_text', source: 'Huur van september ⟦1⟧', lang: 'en', text: 'My rent ⟦1⟧' }, NOW);
  await translationStore(db).add([stored({ text: 'Rent, once more ⟦1⟧' })], NOW); // a late answer
  const by = async (raw: string) => { const s = (await readShown(db, [{ key: 1, raw, item: { kind: 'tx_text', raw, known: [], person: false } }], 'en')).shown[1]; return [s.text, s.by]; };
  expect([await by('huur oktober'), await by('huur november'), await by(RAW)]).toEqual([['rent October', 'google'], ['rent November', 'model'], ['My rent 12-09-2026', 'owner']]);
});
test.each([['"As received"', 'original'], ['nothing, as after an update', null]])('S-59: the setting says %s: no stored translation and nothing missing, in one statement; the app’s own word list still helps, it sends nothing', async (_what, value) => {
  const { raw, db } = await world(stored());
  await setSetting(db, 'translate.mode', value);
  const spy = jest.spyOn(raw, 'prepare');
  expect(await readShown(db, [bank(RAW), bank('Boodschappen', [], 2)], 'en')).toEqual({ missing: [], shown: { 1: { text: RAW, original: null, by: null }, 2: { text: 'Groceries', original: 'Boodschappen', by: null } } });
  expect(spy).toHaveBeenCalledTimes(1);
});
test('S-32: while the list of names cannot be read nothing is named as missing, and what is there still shows', async () => {
  const { db } = await world(stored());
  await db.insert(settings).values({ key: 'translate.names', value: '["Noor","Emr', updatedAt: 't' });
  const r = await readShown(db, [bank(RAW), bank('Maandelijkse bijdrage sportschool', [], 2)], 'en');
  expect([r.shown[1].text, r.missing]).toEqual(['Rent for September 12-09-2026', []]);
});
test('in Arabic a value that comes back keeps its own direction', async () => {
  const { db } = await world(stored({ lang: 'ar', text: 'إيجار ⟦1⟧' }));
  expect((await readShown(db, [bank(RAW)], 'ar')).shown[1]).toEqual({ text: 'إيجار \u206812-09-2026\u2069', original: RAW, by: 'google' });
});
test('two statements for thirty texts of one kind; none for no text', async () => {
  const { raw, db } = await world(stored());
  const spy = jest.spyOn(raw, 'prepare');
  const r = await readShown(db, Array.from({ length: 30 }, (_v, i) => bank(i ? `Contributie sport ${'abcdefghijklmnopqrstuvwxyzäöüéè'[i]}` : RAW, [], i)), 'en');
  expect([Object.keys(r.shown).length, r.shown[0].text, spy.mock.calls.length]).toEqual([30, 'Rent for September 12-09-2026', 2]);
  await readShown(db, [], 'en');
  expect(spy.mock.calls).toHaveLength(2);
});
test('a text whose numbers only are written in another way is one text: no second line, nobody named', async () => {
  const { db } = await world();
  const r = await readShown(db, [line('Cola zero 1,5L')], 'en');
  expect(r.shown).toEqual({ 1: { text: 'Cola zero 1.5L', original: null, by: null } });
});

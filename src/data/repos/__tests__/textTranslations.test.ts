import { makeTestDb } from '@/data/__tests__/testDb';
import { textTranslations } from '@/data/schema';
import { memoryStore } from '@/test-utils/translationStore';
import type { NewRow, Store } from '@/integrations/translate';
import { insertTransactions, upsertAccount } from '../import';
import { forgetTranslations, pruneTranslations, restoreAutomatic, setUserTranslation, translationStore } from '../textTranslations';

const NOW = new Date('2026-10-10T09:00:00Z');
const LATER = new Date('2026-11-10T09:00:00Z');
const row = (over: Partial<NewRow> = {}): NewRow => ({ kind: 'tx_text', source: 'Huur september', sourceLang: 'nl', lang: 'en', text: 'Rent September', origin: 'machine', checked: 'ok', leftBy: null, ...over });
const M = 'translate@v1|deepseek|m';
type Db = ReturnType<typeof makeTestDb>['db'];
const all = async (db: Db) => (await db.select().from(textTranslations)).map((r) => [r.kind, r.source, r.lang, r.text, r.origin, r.checked, r.leftBy]);
const only = async (store: Store, source: string) => (await store.get('tx_text', [source], 'en')).get(source)!;

// The flow knows the store by its rules only. The table and the one in memory (test-utils/translationStore.ts) keep the same ones.
describe.each([['the table', (db: Db): Store => translationStore(db)], ['in memory', (): Store => memoryStore()]] as const)('the store: %s', (_name, make) => {
  const store = () => make(makeTestDb().db);

  test('a text is stored once per kind and language, and a second one changes nothing', async () => {
    const s = store();
    expect(await s.add([row(), row({ lang: 'ar', text: 'إيجار سبتمبر' }), row({ kind: 'receipt_line', text: 'Rent Sept.' })], NOW)).toBe(3);
    expect(await s.add([row({ text: 'Something else' })], LATER)).toBe(0);
    const got = await s.get('tx_text', ['Huur september', 'unknown', 'Huur september'], 'en');
    expect([...got]).toEqual([['Huur september', expect.objectContaining({ text: 'Rent September', origin: 'machine', checked: 'ok', leftBy: null, updatedAt: NOW.toISOString() })]]);
    expect((await s.get('tx_text', ['Huur september'], 'ar')).get('Huur september')!.text).toBe('إيجار سبتمبر');
    expect((await s.get('receipt_line', ['Huur september'], 'en')).get('Huur september')!.text).toBe('Rent Sept.');
    expect((await s.get('order_line', ['Huur september'], 'en')).size).toBe(0);
    expect((await s.get('tx_text', [], 'en')).size).toBe(0);
  });
  test('450 texts: written and read in parts, all there', async () => {
    const s = store();
    const rows = Array.from({ length: 450 }, (_v, i) => row({ source: `s${i}`, text: `t${i}` }));
    expect(await s.add(rows, NOW)).toBe(450);
    expect(await s.add(rows, NOW)).toBe(0);
    expect((await s.get('tx_text', rows.map((r) => r.source), 'en')).size).toBe(450);
  });
  test('add replaces a text a model left without a translation, in its own row, and no other', async () => {
    const s = store();
    const states = [['none', 'left', M], ['none', 'ok', null], ['machine', 'left', M], ['machine', 'flagged', null], ['machine', 'ok', null], ['ai', 'polished', null], ['same', 'ok', null]] as const;
    await s.add(states.map(([origin, checked, leftBy]) => row({ source: `${origin} ${checked}`, text: 'old', sourceLang: null, origin, checked, leftBy })), NOW);
    const id = (await only(s, 'none left')).id;
    expect(await s.add(states.map(([origin, checked]) => row({ source: `${origin} ${checked}`, text: 'new', origin: 'ai', checked: 'polished' })), LATER)).toBe(1);
    expect(await only(s, 'none left')).toMatchObject({ id, text: 'new', origin: 'ai', checked: 'polished', leftBy: null, updatedAt: LATER.toISOString() });
    for (const [origin, checked, leftBy] of states.slice(1)) expect(await only(s, `${origin} ${checked}`)).toMatchObject({ text: 'old', origin, checked, leftBy, updatedAt: NOW.toISOString() });
  });
  test('flagged: what is doubted, and what another model left; Google’s only, the oldest first, per language', async () => {
    const s = store();
    await s.add([
      row({ source: 'a', checked: 'flagged' }), row({ source: 'b' }), row({ source: 'c', checked: 'left', leftBy: M }), row({ source: 'd', checked: 'flagged' }),
      row({ source: 'e', origin: 'none', checked: 'left', leftBy: M }), row({ source: 'f', origin: 'ai', checked: 'polished' }), row({ source: 'a', lang: 'ar', checked: 'flagged' }),
    ], NOW);
    const names = async (limit: number, model: string) => (await s.flagged('en', limit, model)).map((r) => r.source);
    expect([await names(9, M), await names(9, 'another'), await names(2, 'another')]).toEqual([['a', 'd'], ['a', 'c', 'd'], ['a', 'c']]);
    expect((await s.flagged('en', 1, M))[0]).toMatchObject({ kind: 'tx_text', source: 'a', text: 'Rent September' });
  });
  test('improve, settle and leave', async () => {
    const s = store();
    await s.add(['a', 'b', 'c', 'd'].map((source, i) => row({ source, checked: i < 2 ? 'flagged' : i === 2 ? 'left' : 'ok', leftBy: i === 2 ? M : null })), NOW);
    const ids = await Promise.all(['a', 'b', 'c', 'd'].map(async (x) => (await only(s, x)).id));
    const brief = async () => Promise.all(['a', 'b', 'c', 'd'].map(async (x) => { const r = await only(s, x); return [r.text, r.origin, r.checked, r.leftBy, r.updatedAt === LATER.toISOString()]; }));
    await s.improve(ids[2], 'Better', LATER);
    await s.leave([ids[0], ids[3]], M, LATER); // the last one is not doubted
    await s.settle([ids[1], ids[2], ids[3]], LATER); // the third is not any more
    expect(await brief()).toEqual([['Rent September', 'machine', 'left', M, true], ['Rent September', 'machine', 'ok', null, true], ['Better', 'ai', 'polished', null, true], ['Rent September', 'machine', 'ok', null, false]]);
    await s.settle([ids[0]], LATER);
    expect((await only(s, 'a'))).toMatchObject({ checked: 'ok', leftBy: null });
    const many = Array.from({ length: 450 }, (_v, i) => row({ source: `m${i}`, checked: 'flagged' }));
    await s.add(many, NOW);
    await s.leave((await s.flagged('en', 999, M)).map((r) => r.id), M, NOW);
    expect(await s.flagged('en', 999, M)).toEqual([]);
  });
});

describe('the owner’s own text', () => {
  const mine = { kind: 'tx_text', source: 'Huur september', lang: 'en', text: 'My rent' } as const;
  test('replaces what is there, and none of the six touches it', async () => {
    const { db } = makeTestDb();
    const s = translationStore(db);
    await s.add([row({ checked: 'left', leftBy: M })], NOW);
    const { id } = await only(s, mine.source);
    await setUserTranslation(db, mine, LATER);
    expect(await only(s, mine.source)).toEqual({ id, sourceLang: 'nl', text: 'My rent', origin: 'user', checked: 'ok', leftBy: null, updatedAt: LATER.toISOString() });
    await s.add([row({ text: 'Machine again' })], LATER);
    await s.improve(id, 'AI', LATER);
    await s.leave([id], M, LATER);
    await s.settle([id], LATER);
    expect([await all(db), await s.flagged('en', 9, 'another')]).toEqual([[['tx_text', 'Huur september', 'en', 'My rent', 'user', 'ok', null]], []]);
  });
  test('may be the first one for its text', async () => {
    const { db } = makeTestDb();
    await setUserTranslation(db, mine, NOW);
    await setUserTranslation(db, { ...mine, text: 'Our rent' }, LATER);
    expect(await db.select().from(textTranslations)).toMatchObject([{ text: 'Our rent', origin: 'user', sourceLang: null, createdAt: NOW.toISOString(), updatedAt: LATER.toISOString() }]);
  });
  test('"Restore automatic" takes it away, and a text without a translation, and nothing else', async () => {
    const { db } = makeTestDb();
    await translationStore(db).add([row({ source: 'a' }), row({ source: 'b', origin: 'none' }), row({ source: 'Huur september', lang: 'ar' })], NOW);
    await setUserTranslation(db, mine, NOW);
    for (const source of ['a', 'b', mine.source]) await restoreAutomatic(db, { kind: 'tx_text', source, lang: 'en' });
    expect((await all(db)).map(([, source, lang]) => [source, lang])).toEqual([['a', 'en'], ['Huur september', 'ar']]);
  });
});

describe('texts that are gone', () => {
  async function filled() {
    const { db } = makeTestDb();
    const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
    const tx = (n: number, textSource: string | null) => ({ accountId, bookingDate: '2026-09-12', amountCents: -1000, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'k', source: 'camt', dedupeHash: `h${n}`, createdAt: 't', textSource });
    await insertTransactions(db, [tx(1, 'kept'), tx(2, 'kept'), tx(3, ''), tx(4, null)]);
    const s = translationStore(db);
    await s.add([row({ source: 'kept' }), row({ source: 'gone' }), row({ source: 'gone', lang: 'ar' }), row({ kind: 'order_line', source: 'old line' }), row({ kind: 'agenda_text', source: 'old item' })], NOW);
    await s.add([row({ kind: 'order_line', source: 'new line' })], LATER);
    await setUserTranslation(db, { kind: 'tx_text', source: 'gone', lang: 'nl', text: 'mine' }, NOW);
    await setUserTranslation(db, { kind: 'order_line', source: 'mine', lang: 'nl', text: 'mine' }, NOW);
    return { db, left: async () => (await all(db)).map(([kind, source, lang]) => `${kind} ${source} ${lang}`).sort() };
  }
  const EVERYTHING = ['agenda_text old item en', 'order_line mine nl', 'order_line new line en', 'order_line old line en', 'tx_text gone ar', 'tx_text gone en', 'tx_text gone nl', 'tx_text kept en'];
  const without = (...gone: string[]) => EVERYTHING.filter((x) => !gone.includes(x));
  test('pruneTranslations: bank texts no transaction has, the others older than the day; the owner’s stay', async () => {
    const { db, left } = await filled();
    expect(await left()).toEqual(EVERYTHING);
    expect(await pruneTranslations(db, { kinds: ['tx_text'] })).toBe(2);
    expect(await left()).toEqual(without('tx_text gone ar', 'tx_text gone en'));
    expect(await pruneTranslations(db)).toBe(0); // without a day no line is too old
    expect(await pruneTranslations(db, { cutoff: '2026-11-01' })).toBe(2);
    expect(await left()).toEqual(['order_line mine nl', 'order_line new line en', 'tx_text gone nl', 'tx_text kept en']);
  });
  test('with `all` every row of the kinds goes, the owner’s too', async () => {
    const { db, left } = await filled();
    expect(await pruneTranslations(db, { kinds: ['order_line', 'agenda_text'], all: true })).toBe(4);
    expect(await left()).toEqual(['tx_text gone ar', 'tx_text gone en', 'tx_text gone nl', 'tx_text kept en']);
    await pruneTranslations(db, { all: true });
    expect(await left()).toEqual([]);
  });
  test('forgetTranslations: these texts in every language, the owner’s included', async () => {
    const { db, left } = await filled();
    await forgetTranslations(db, 'tx_text', ['gone', 'unknown', 'old line']);
    expect(await left()).toEqual(without('tx_text gone ar', 'tx_text gone en', 'tx_text gone nl'));
    await forgetTranslations(db, 'order_line', []);
    expect(await left()).toHaveLength(5);
  });
});

test('the queries of the store and of the step read an index', async () => {
  const { raw } = makeTestDb();
  const plan = (q: string) => (raw.prepare(`explain query plan ${q.replace(/\?/g, '1')}`).all() as { detail: string }[]).map((r) => r.detail).join('; ');
  const log: string[] = [];
  const { db, raw: spied } = makeTestDb();
  const prepare = spied.prepare.bind(spied);
  (spied as unknown as { prepare: (q: string) => unknown }).prepare = (q: string) => { log.push(q); return prepare(q); };
  const s = translationStore(db);
  await s.get('tx_text', ['a'], 'en');
  await s.flagged('en', 50, M);
  await pruneTranslations(db, { kinds: ['tx_text'] });
  await forgetTranslations(db, 'tx_text', ['a']);
  expect(log.map(plan)).toEqual([
    expect.stringMatching(/SEARCH text_translations USING INDEX text_translations_key_idx/),
    expect.stringMatching(/SEARCH text_translations USING INDEX text_translations_open_idx/),
    expect.stringMatching(/SEARCH (?:t|transactions) USING COVERING INDEX transactions_text_source_idx/),
    expect.stringMatching(/SEARCH text_translations USING (?:COVERING )?INDEX text_translations_key_idx/),
  ]);
});

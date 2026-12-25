import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import { settings, shareMembers } from '@/data/schema';
import { fakeClassifierFetch, type FakeRequest } from '@/integrations/classifier/testing';
import { setTaskConfig, type TaskConfig } from '@/integrations/model';
import { newCalls, translateFetch, type Fakes } from '@/test-utils/translateFetch';
import { switchOn } from '@/test-utils/translationOn';
import { mirroredStore } from '@/test-utils/translationStore';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockKeys.get(id) ?? null,
  setApiKey: async (id: string, key: string | null) => { if (key) mockKeys.set(id, key); else mockKeys.delete(id); },
}));
import { repolishFlagged, translateTexts, type FlowItem, type FlowOpts } from '../flow';
import { send, testModel, type Outgoing } from '../gate';
import { saveKey, setKeyState } from '../keys';

// The owner's own AI model translates; Google is an extra that is off (kompas-ui-spec.md §5.56, docs/DECISIONS.md 26 Dec 2026).
// The owner has had a key for that model all along, so here is above all what must NOT happen: nothing goes before the owner
// turned the switch on for this provider at this address. Every name is made up.
const NOW = new Date('2026-10-10T09:00:00Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const DEEPSEEK: TaskConfig = { providerId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'm' };
const HOME: TaskConfig = { providerId: 'custom', baseUrl: 'http://192.168.1.5:11434/v1', model: 'm' };
type Db = ReturnType<typeof makeTestDb>['db'];

const bank = (raw: string, over: { known?: string[]; person?: boolean } = {}): FlowItem => ({ kind: 'tx_text', raw, known: [], person: false, ...over });
const line = (raw: string, kind: 'order_line' | 'receipt_line' = 'order_line'): FlowItem => ({ kind, raw, known: [] });
const agenda = (raw: string): FlowItem => ({ kind: 'agenda_text', raw, known: [] });
const ALL = [bank('Huur januari'), line('Zwarte leren jas'), line('Verse volle melk met vanille', 'receipt_line'), agenda('Tandarts controle')];
/** What the constant looks like: the one text that may go before a test worked. */
const SAMPLE = 'Huur september';
const answer = (items: { id: number; ORIGINAL: string }[]) => items.map((i) => ({ id: i.id, text: `${i.ORIGINAL} (en)` }));

/** Google, the classifier and the owner's model in one fetch. */
function peers(fakes: Fakes = {}) {
  const calls = newCalls();
  const asked: FakeRequest[] = [];
  const f = fakeClassifierFetch((req) => { asked.push(req); return Object.fromEntries(Object.keys(req.questions).map((id) => [id, { choice: 'housing', confidence: 0.95 }])); }, translateFetch({ google: { translate: (h) => `${h} (g)` }, model: answer, ...fakes }, calls));
  return { f, calls, asked, sent: () => [calls.google.length, asked.length, calls.model.length], texts: () => calls.model.map((c) => c.ITEMS.map((i) => i.ORIGINAL)) };
}
/** Everything there is: a key of Google that works, the classifier, the owner's model. Not yet turned on. */
async function world(config: TaskConfig | null = DEEPSEEK) {
  const { db } = makeTestDb();
  mockKeys.clear();
  for (const id of ['google-translate', 'typesafe', 'deepseek', 'openai']) mockKeys.set(id, `key-of-${id}`);
  await setKeyState(db, 'works');
  if (config) await setTaskConfig(db, 'default', config);
  return { db, store: mirroredStore(db) };
}
type World = Awaited<ReturnType<typeof world>>;
const run = ({ db, store }: World, items: FlowItem[], f: typeof fetch, over: Partial<FlowOpts> = {}) => translateTexts(db, items, { store, target: 'en', maxBatches: 3, now: NOW, fetchImpl: f, ...over });
/** The model's server answers with this status. */
const status = (n: number) => (async () => ({ ok: false, status: n, text: async () => 'Not for: Huur september' })) as unknown as typeof fetch;
const counting = (f: typeof fetch) => { const seen: string[] = []; return { seen, f: (async (url: string, init: RequestInit) => { seen.push(String(init.body)); return f(url, init); }) as unknown as typeof fetch }; };
const used = async (db: Db) => (await getSetting<number>(db, 'translate.modelChars.2026-10')) ?? 0;

describe('S-52, S-59: nothing starts by itself', () => {
  test.each<[string, unknown]>([['nothing, as after an update', undefined], ['null', null], ['"As received"', 'original'], ['true', true], ['"on"', 'on']])('the setting says %s: nobody gets anything, whatever keys there are', async (_what, value) => {
    const w = await world();
    if (value !== undefined) await setSetting(w.db, 'translate.mode', value);
    const p = peers();
    expect(await run(w, ALL, p.f)).toMatchObject({ handled: 0, stored: 0, stop: 'as-received' });
    const text: Outgoing & { machine: string } = { kind: 'tx_text', source: SAMPLE, known: [], person: false, listed: true, machine: 'Rent September' };
    for (const to of ['google', 'classifier', 'model'] as const) expect((await send(w.db, to as 'model', [text], { target: 'en', now: NOW, fetchImpl: p.f })).stop).toBe('as-received');
    expect(p.sent()).toEqual([0, 0, 0]);
  });
  test('a new key of Google, a new key of the model and a new model do not turn it on', async () => {
    const w = await world(null);
    const p = peers();
    expect(await saveKey(w.db, 'made-up_key.0123456789-abcdefghij')).toBe(true);
    await setKeyState(w.db, 'works');
    await setTaskConfig(w.db, 'default', DEEPSEEK);
    mockKeys.set('deepseek', 'another-key');
    await run(w, ALL, p.f);
    await setTaskConfig(w.db, 'default', { ...DEEPSEEK, model: 'm2' });
    await run(w, ALL, p.f);
    expect(p.sent()).toEqual([0, 0, 0]);
  });
});

describe('S-51: who translates', () => {
  test.each<[string, unknown]>([['nothing is chosen', null], ['the model is chosen', 'model'], ['the setting says something else', 7]])('%s: every kind goes to the owner’s model, nothing to Google or the classifier', async (_what, engine) => {
    const w = await world();
    await switchOn(w.db);
    await setSetting(w.db, 'translate.engine', engine);
    const p = peers();
    expect(await run(w, ALL, p.f)).toMatchObject({ handled: 4, stored: 4, stop: null });
    expect(p.sent()).toEqual([0, 0, 1]);
    expect(w.store.rows.map((r) => [r.kind, r.origin, r.checked, r.sourceLang])).toEqual(expect.arrayContaining(ALL.map((i) => [i.kind, 'ai', 'polished', null])));
  });
  test('nor by the way of the gate', async () => {
    const w = await world();
    await switchOn(w.db);
    const p = peers();
    const text: Outgoing & { machine: string } = { kind: 'tx_text', source: 'Huur januari', known: [], person: false, listed: true, machine: 'Rent January' };
    for (const to of ['google', 'classifier'] as const) expect(await send(w.db, to as 'classifier', [text], { target: 'en', now: NOW, fetchImpl: p.f })).toEqual({ stop: 'not-chosen', withheld: [], answers: [null] });
    expect(p.sent()).toEqual([0, 0, 0]);
  });
  test('Google is chosen: Google first, as it was', async () => {
    const w = await world();
    await switchOn(w.db, 'google');
    const p = peers();
    await run(w, ALL.slice(0, 3), p.f);
    expect(p.calls.google).toHaveLength(1);
  });
  test('a change of who translates asks nothing again, in either direction', async () => {
    for (const [first, then] of [['model', 'google'], ['google', 'model']] as const) {
      const w = await world();
      await switchOn(w.db, first);
      await run(w, ALL, peers().f);
      const before = w.store.rows.map((r) => [r.source, r.text]);
      await switchOn(w.db, then);
      const p = peers();
      expect(await run(w, ALL, p.f)).toMatchObject({ handled: 4, stored: 0, stop: null });
      expect([then, p.sent(), w.store.rows.map((r) => [r.source, r.text])]).toEqual([then, [0, 0, 0], before]);
    }
  });
  test('S-67: what Google left in doubt is not offered to the model once the model is chosen', async () => {
    const w = await world();
    await w.store.add([{ kind: 'order_line', source: 'Zwarte jas', sourceLang: 'nl', lang: 'en', text: 'Black coat', origin: 'machine', checked: 'flagged', leftBy: null }], NOW);
    const p = peers();
    const again = () => repolishFlagged(w.db, { store: w.store, target: 'en', now: NOW, fetchImpl: p.f });
    await switchOn(w.db, 'model');
    expect([await again(), p.sent()]).toEqual([0, [0, 0, 0]]);
    await switchOn(w.db, 'google');
    expect([await again(), p.sent()]).toEqual([1, [0, 0, 1]]);
  });
  test('S-67: Google is chosen and its key refused: nothing goes, and nothing goes to the model instead', async () => {
    const w = await world();
    await switchOn(w.db, 'google');
    await setKeyState(w.db, 'refused');
    const p = peers();
    expect(await run(w, ALL, p.f)).toMatchObject({ stored: 0, stop: 'no-key' });
    expect(p.sent()).toEqual([0, 0, 0]);
  });
});

describe('S-60: the yes is for one provider at one address', () => {
  const OTHER: [string, TaskConfig, TaskConfig][] = [
    ['another provider', DEEPSEEK, { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'm' }],
    ['an address of somebody’s own, which needs no key', DEEPSEEK, HOME],
    ['the same kind at another address', HOME, { ...HOME, baseUrl: 'https://example.org/v1' }],
  ];
  test.each(OTHER)('%s: nothing goes until the owner says yes again', async (_what, first, next) => {
    for (const engine of ['model', 'google'] as const) {
      const w = await world(first);
      await switchOn(w.db, engine);
      await setTaskConfig(w.db, 'default', next);
      const p = peers();
      expect(await run(w, ALL, p.f)).toMatchObject({ stored: 0, stop: 'ask' });
      expect([engine, p.sent()]).toEqual([engine, [0, 0, 0]]);
      await switchOn(w.db, engine);
      expect((await run(w, ALL, p.f)).stop).toBeNull();
    }
  });
  test('a model for this task alone counts too', async () => {
    const w = await world();
    await switchOn(w.db);
    await setSetting(w.db, 'ai.translate', HOME);
    const p = peers();
    expect((await run(w, ALL, p.f)).stop).toBe('ask');
    expect(p.sent()).toEqual([0, 0, 0]);
  });
  test('another model of the same provider needs no new yes', async () => {
    const w = await world();
    await switchOn(w.db);
    await setTaskConfig(w.db, 'default', { ...DEEPSEEK, model: 'm2' });
    expect(await run(w, ALL, peers().f)).toMatchObject({ handled: 4, stop: null });
  });
  test('without a model the switch goes off, and a model that comes later finds it off', async () => {
    const w = await world();
    await switchOn(w.db);
    await setSetting(w.db, 'ai.default', null);
    const p = peers();
    expect((await run(w, ALL, p.f)).stop).toBe('as-received');
    expect(await getSetting(w.db, 'translate.mode')).toBe('original');
    await setTaskConfig(w.db, 'default', DEEPSEEK);
    await run(w, ALL, p.f);
    expect(p.sent()).toEqual([0, 0, 0]);
  });
});

describe('S-62: the constant is the test, before the first text', () => {
  /** Turned on, and no test was made yet. */
  async function untested() {
    const w = await world();
    await switchOn(w.db);
    await setSetting(w.db, 'translate.modelState', null);
    return w;
  }
  test('it goes first and by itself; after that only texts', async () => {
    const w = await untested();
    const p = peers();
    await run(w, [bank('Huur januari')], p.f);
    await run(w, [bank('huur oktober')], p.f);
    expect(p.texts()).toEqual([[SAMPLE], ['Huur januari'], ['huur oktober']]);
    await setTaskConfig(w.db, 'default', { ...DEEPSEEK, model: 'm2' }); // another model has to show that it can
    await run(w, [line('Zwarte leren jas')], p.f);
    expect(p.texts().slice(3)).toEqual([[SAMPLE], ['Zwarte leren jas']]);
  });
  test.each([401, 402, 403, 404])('HTTP %s for the constant: no text goes, now or later, until a test works', async (code) => {
    const w = await untested();
    const c = counting(status(code));
    for (const minutes of [0, 5, 60 * 48]) expect((await run(w, [bank('Huur januari')], c.f, { now: later(minutes) })).stop).toBe('refused');
    expect(c.seen).toHaveLength(1);
    expect(c.seen[0]).toContain(SAMPLE);
    expect(c.seen[0]).not.toContain('Huur januari');
    expect(await testModel(w.db, { now: NOW, fetchImpl: status(code) })).toBe('refused');
    const p = peers();
    expect(await testModel(w.db, { now: NOW, fetchImpl: p.f })).toBe('ok');
    expect((await run(w, [bank('Huur januari')], p.f)).stop).toBeNull();
    expect(p.texts()).toEqual([[SAMPLE], ['Huur januari']]);
  });
  test.each([401, 402, 403, 404])('HTTP %s for a text of a model that worked: kept as well, and nothing is written off', async (code) => {
    const w = await world();
    await switchOn(w.db);
    const c = counting(status(code));
    for (let i = 0; i < 3; i++) expect(await run(w, ALL, c.f)).toMatchObject({ stored: 0, stop: 'refused' });
    expect([c.seen.length, w.store.rows]).toEqual([1, []]);
  });
  test('a model that gives no usable translation of it, or refuses it with another number, does not get a text either', async () => {
    for (const f of [peers({ model: () => 'garbage' }).f, peers({ model: () => [] }).f, peers({ model: (i) => i.map((x) => ({ id: x.id, text: 'Rent 950' })) }).f, status(400)]) {
      const w = await untested();
      const c = counting(f);
      expect((await run(w, [bank('Huur januari')], c.f)).stop).toBe('refused');
      const n = c.seen.length;
      await run(w, [bank('Huur januari')], c.f);
      expect(c.seen).toHaveLength(n);
      expect(c.seen.join('')).not.toContain('Huur januari');
    }
  });
  test('too much traffic, a broken server or no network is no refusal: the constant goes again at the next run, a text does not', async () => {
    const offline = (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch;
    for (const f of [status(429), status(500), offline]) {
      const w = await untested();
      const c = counting(f);
      for (let i = 0; i < 2; i++) expect((await run(w, [bank('Huur januari')], c.f)).stop).toBe('network');
      expect([c.seen.length, c.seen.join('').includes('Huur januari')]).toEqual([2, false]);
      expect((await run(w, [bank('Huur januari')], peers().f)).stop).toBeNull();
    }
  });
  test('one slow answer stops an hour, not a day; a test that works ends the wait', async () => {
    const w = await world();
    await switchOn(w.db);
    const hang = (() => new Promise(() => undefined)) as unknown as typeof fetch;
    jest.useFakeTimers();
    try {
      const slow = run(w, [bank('Huur januari')], hang);
      await jest.advanceTimersByTimeAsync(30_000);
      expect((await slow).stop).toBe('silent');
    } finally {
      jest.useRealTimers();
    }
    const p = peers();
    expect((await run(w, [bank('Huur januari')], p.f, { now: later(59) })).stop).toBe('silent');
    expect(p.sent()).toEqual([0, 0, 0]);
    expect((await run(w, [bank('Huur januari')], p.f, { now: later(61) })).stop).toBeNull();
    await setSetting(w.db, 'translate.modelSilent', { who: 'deepseek|m|https://api.deepseek.com/v1', until: later(60).toISOString() });
    expect((await run(w, [bank('huur oktober')], p.f)).stop).toBe('silent');
    expect(await testModel(w.db, { now: NOW, fetchImpl: p.f })).toBe('ok');
    expect((await run(w, [bank('huur oktober')], p.f)).stop).toBeNull();
  });
});

describe('S-57, S-63: every request counts', () => {
  test('the characters of the texts, per month and apart from Google’s', async () => {
    const w = await world();
    await switchOn(w.db);
    await run(w, ALL, peers().f);
    expect(await used(w.db)).toBe(ALL.reduce((n, i) => n + i.raw.length, 0));
    expect(await getSetting(w.db, 'translate.chars.2026-10')).toBeNull();
  });
  test('a repeat after an answer that is no JSON, and the halves', async () => {
    const w = await world();
    await switchOn(w.db);
    const p = peers({ model: () => 'garbage' });
    await run(w, ALL, p.f);
    expect(p.calls.model).toHaveLength(6); // four texts, two halves; each asked a second time by the model layer
    expect(await used(w.db)).toBe(p.texts().flat().reduce((n, t) => n + t.length, 0));
  });
  test('the limit is looked at before each of them', async () => {
    const w = await world();
    await switchOn(w.db);
    await setSetting(w.db, 'translate.modelChars.2026-10', 449_890); // 110 left
    const p = peers({ model: () => 'garbage' });
    expect((await run(w, [bank('Huur januari')], p.f)).stop).toBe('quota');
    expect(p.calls.model).toHaveLength(1); // the repeat finds fewer than 100 left
    expect((await run(w, [bank('Huur januari')], p.f)).stop).toBe('quota');
    expect([p.calls.model.length, await used(w.db)]).toEqual([1, 449_890 + 'Huur januari'.length]);
    expect((await run(w, [bank('Huur januari')], peers().f, { now: new Date('2026-11-01T12:00:00Z') })).stop).toBeNull();
  });
  test('what cannot be counted is not sent', async () => {
    const { raw, db } = makeTestDb();
    mockKeys.clear();
    mockKeys.set('deepseek', 'k');
    await setTaskConfig(db, 'default', DEEPSEEK);
    await switchOn(db);
    raw.exec("create trigger full before insert on settings when new.key like 'translate.modelChars%' begin select raise(abort, 'disk full'); end");
    const p = peers();
    expect(await run({ db, store: mirroredStore(db) }, [bank('Huur januari')], p.f)).toMatchObject({ stored: 0, stop: 'network' });
    expect(p.sent()).toEqual([0, 0, 0]);
  });
});

test.each(['model', 'google'] as const)('S-64, %s: the texts of one request stand by their letters, and nothing tells the order they came in', async (engine) => {
  const w = await world();
  await switchOn(w.db, engine);
  const p = peers();
  const newestFirst = [line('Zwarte leren jas'), bank('Huur januari'), line('Blauwe wollen trui'), line('Verse volle melk')];
  const r = await run(w, newestFirst, p.f);
  const sorted = ['Blauwe wollen trui', 'Huur januari', 'Verse volle melk', 'Zwarte leren jas'];
  if (engine === 'model') expect(p.calls.model[0].ITEMS.map((i) => [i.id, i.ORIGINAL])).toEqual(sorted.map((s, i) => [i, s]));
  else expect(p.calls.google[0].q).toEqual(sorted);
  // Every answer still finds its own text.
  expect(r.done).toEqual(newestFirst.map((i) => i.raw));
  for (const row of w.store.rows) expect(row.text).toContain(row.source);
});

describe('S-54: what may be sent is the same for the owner’s model as for Google', () => {
  const RULES: [rule: string, item: FlowItem, sent: string | null][] = [
    ['S-10, a word no list has is held back', bank('Huur sophie september'), 'Huur ⟦1⟧ september'],
    ['who was paid is held back', bank('Huur karin', { known: ['Karin Zandberg'] }), 'Huur ⟦1⟧'],
    ['a member of the household is held back', bank('Cadeau noor'), 'Cadeau ⟦1⟧'],
    ['a name of the list is held back', bank('Cadeau kerst'), 'Cadeau ⟦1⟧'],
    ['a name in the other script too', agenda('موعد مع نور دي ويت'), 'موعد مع ⟦1⟧'],
    ['a day, an account and an amount are held back', bank('Huur september 12-09-2026 NL91ABNA0417164300 € 12,50'), 'Huur september ⟦1⟧ € ⟦2⟧'],
    ['P-2, a payment to a person with such a word does not go', bank('alimentatie sophie september', { known: ['Anna Bakker'], person: true }), null],
    ['a fixed cost to a person goes with words of the lists', bank('Huur garage januari', { known: ['Anna Bakker'], person: true }), 'Huur garage januari'],
    ['S-12, a line about a person does not go', line('Fotoboek familie Jansen'), null],
    ['nor one with an address', line('Levering Dorpsstraat 5, 5280 AB Boxtel'), null],
    ['nor one with a name of the household', line('Mok Noor'), null],
    ['nor one that names who helped', line('Geholpen door Lisa', 'receipt_line'), null],
    ['the price of a line is held back', line('Verse volle melk met vanille 2,49', 'receipt_line'), 'Verse volle melk met vanille ⟦1⟧'],
    ['an appointment goes without names and times', agenda('Gesprek met juf Marieke over Noor om 10:30'), 'Gesprek met juf ⟦1⟧ over ⟦2⟧ om ⟦3⟧'],
    ['what the app’s own list knows does not go', bank('Boodschappen'), null],
    ['nor a text that is too long', bank('huur '.repeat(101).trim()), null],
    ['nor one of numbers only', bank('12-09-2026 € 12,50'), null],
  ];
  const on = async () => {
    const w = await world();
    await w.db.insert(shareMembers).values([{ id: 'a', name: 'Noor', color: 'c1', publicKey: 'k', joinedAt: 't' }, { id: 'b', name: 'Kerst', color: 'c2', publicKey: 'k', joinedAt: 't', removedAt: 't' }]);
    await setSetting(w.db, 'translate.names', ['نور دي ويت']);
    await switchOn(w.db);
    return w;
  };
  test.each(RULES)('%s', async (_rule, item, sent) => {
    const p = peers();
    await run(await on(), [item], p.f);
    expect(p.texts()).toEqual(sent === null ? [] : [[sent]]);
    expect(p.sent().slice(0, 2)).toEqual([0, 0]);
  });
  test('nothing private is in the whole request, and nothing is said of the shop, the day or the amount', async () => {
    const p = peers();
    const c = counting(p.f);
    await run(await on(), RULES.map(([, item]) => item), c.f);
    expect(c.seen.length).toBeGreaterThan(0);
    expect(c.seen.join('')).not.toMatch(/sophie|karin|zandberg|noor|kerst|bakker|jansen|boxtel|lisa|marieke|NL91|0417|12-09|12,50|2,49|10:30|نور/i);
    expect(Object.keys(p.calls.model[0]).sort()).toEqual(['ITEMS', 'SCHEMA', 'TARGET']);
    for (const i of p.calls.model.flatMap((x) => x.ITEMS)) expect(Object.keys(i).sort()).toEqual(['ID', 'KIND', 'MACHINE', 'ORIGINAL'].map((k) => (k === 'ID' ? 'id' : k)).sort());
  });
  test.each(['["Noor de Wit","Emr', '{"a":"Noor"}', '7'])('S-32, a list of names nobody can read stops everything: %s', async (value) => {
    const w = await on();
    await w.db.insert(settings).values({ key: 'translate.names', value, updatedAt: 't' }).onConflictDoUpdate({ target: settings.key, set: { value } });
    const p = peers();
    expect((await run(w, ALL, p.f)).stop).toBe('names');
    expect(p.sent()).toEqual([0, 0, 0]);
  });
  test('the owner’s own words are never sent and never replaced', async () => {
    const w = await on();
    w.store.edit('tx_text', 'Huur januari', 'en', 'My rent');
    const p = peers();
    expect([...(await run(w, [bank('Huur januari')], p.f)).results.values()]).toEqual([{ text: 'My rent', origin: 'user' }]);
    expect(p.sent()).toEqual([0, 0, 0]);
  });
});

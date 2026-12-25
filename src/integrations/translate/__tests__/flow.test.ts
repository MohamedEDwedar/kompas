import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { llmCalls, settings, shareMembers } from '@/data/schema';
import { fakeClassifierFetch, type FakeRequest } from '@/integrations/classifier/testing';
import { TRANSLATE_PROMPT } from '@/integrations/llm/prompts/translate';
import { setTaskConfig } from '@/integrations/model';
import { log } from '@/lib/log';
import { newCalls, translateFetch, type Fakes } from '@/test-utils/translateFetch';
import { switchOn } from '@/test-utils/translationOn';
import { mirroredStore, type MemoryStore } from '@/test-utils/translationStore';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockKeys.get(id) ?? null,
  setApiKey: async (id: string, key: string | null) => { if (key) mockKeys.set(id, key); else mockKeys.delete(id); },
}));
import { keyOf, needsSending, repolishFlagged, translateTexts, type FlowItem, type FlowOpts } from '../flow';
import { keyState, setKeyState } from '../keys';
import { prepare, restore } from '../mask';
import { addChars, charsThisMonth } from '../usage';

// The flow of an incoming text: what is stored first, then Google, the free rules, the classifier, the owner's model,
// store. The gate decides what may leave (gate.test.ts); here is what is asked, in which order, and what is kept.
const NOW = new Date('2026-10-10T09:00:00Z');
type Db = ReturnType<typeof makeTestDb>['db'];

const DUTCH: [RegExp, string][] = [
  [/Maandelijkse bijdrage voor de sportschool/, 'Monthly contribution for the gym'], [/Verse volle melk met vanille/, 'Fresh whole milk with vanilla'], [/Zwarte leren jas maat/, 'Black leather coat size'],
  [/Huur van/, 'Rent for'], [/Huur/, 'Rent'], [/huur/, 'rent'], [/september/, 'September'], [/januari/, 'January'], [/oktober/, 'October'], [/ordernr/, 'order'], [/betaald door/, 'paid by'],
];
const english = (h: string) => DUTCH.reduce((s, [re, to]) => s.replace(re, to), h);
const better = (items: { id: number; ORIGINAL: string }[]) => items.map((i) => ({ id: i.id, text: `${english(i.ORIGINAL)}.` }));

/** The three receivers in one fetch. `topic`: what the classifier says a translation is about (the original: housing). */
function peers(fakes: Fakes = {}, topic = 'housing') {
  const calls = newCalls();
  const asked: FakeRequest[] = [];
  const f = fakeClassifierFetch((req) => { asked.push(req); return Object.fromEntries(Object.keys(req.questions).map((id) => [id, { choice: id.endsWith('o') ? 'housing' : topic, confidence: 0.95 }])); }, translateFetch({ google: { translate: english }, ...fakes }, calls));
  return { f, calls, asked, sent: () => [calls.google.length, asked.length, calls.model.length], all: () => JSON.stringify([calls, asked]) };
}
async function setup(has: { google?: boolean; jev?: boolean; model?: boolean } = {}) {
  const { db } = makeTestDb();
  mockKeys.clear();
  await setKeyState(db, 'works');
  if (has.google !== false) mockKeys.set('google-translate', 'G-KEY');
  if (has.jev) mockKeys.set('typesafe', 'T-KEY');
  if (has.model) { mockKeys.set('deepseek', 'M-KEY'); await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' }); }
  await switchOn(db, 'google'); // Google first, then the owner's model; the model alone: ownModel.test.ts
  return { db, store: mirroredStore(db) };
}
const opts = (store: MemoryStore, f: typeof fetch, over: Partial<FlowOpts> = {}): FlowOpts => ({ store, target: 'en', maxBatches: 3, now: NOW, fetchImpl: f, ...over });
const bank = (raw: string, over: { known?: string[]; person?: boolean } = {}): FlowItem => ({ kind: 'tx_text', raw, known: [], person: false, ...over });
const line = (raw: string, kind: 'order_line' | 'receipt_line' = 'order_line'): FlowItem => ({ kind, raw, known: [] });
const agenda = (raw: string): FlowItem => ({ kind: 'agenda_text', raw, known: [] });
const RENT = 'Huur van september 12-09-2026 NL91ABNA0417164300';
const brief = (store: MemoryStore) => store.rows.map((r) => [r.source, r.text, r.origin, r.checked]);
afterEach(() => { jest.restoreAllMocks(); });
const CHAT = ['chat', 'completions'].join('/'); // in pieces: only the model layer spells its wire
/** The model's server is there but fails (500). */
const away = (f: typeof fetch) => ((url: string, init: RequestInit) => (String(url).includes(CHAT) ? Promise.resolve({ ok: false, status: 500, text: async () => '' }) : f(url, init))) as unknown as typeof fetch;
const letters = (n: number) => String.fromCharCode(97 + Math.floor(n / 676), 97 + (Math.floor(n / 26) % 26), 97 + (n % 26));
const visits = (n: number) => Array.from({ length: n }, (_v, i) => agenda(`Controle ${letters(i)}`));
const MODEL = { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' };
/** Translations of Google that are doubted. */
const doubt = (store: MemoryStore, n: number) => store.add(Array.from({ length: n }, (_v, i) => ({ kind: 'order_line' as const, source: `Zwarte jas maat ${letters(i)}`, sourceLang: 'nl', lang: 'en' as const, text: `Black coat size ${letters(i)}`, origin: 'machine' as const, checked: 'flagged' as const, leftBy: null })), NOW);
/** How many rows have each mark. */
const marks = (store: MemoryStore) => store.rows.reduce<Record<string, number>>((n, r) => ({ ...n, [`${r.origin} ${r.checked}`]: (n[`${r.origin} ${r.checked}`] ?? 0) + 1 }), {});

describe('what each receiver gets, one text of every kind (table 0.1)', () => {
  const PRIVATE = /lisa|jansen|noor|karin|zandberg|marieke|12-09|2026|12,50|49,95|2,49|NL91|0417|4821773|10:30|dorpsstraat|boxtel/i;
  const everybody = async () => {
    const s = await setup({ jev: true, model: true });
    await s.db.insert(shareMembers).values({ id: 'a', name: 'Noor', color: 'c1', publicKey: 'k', joinedAt: 't' });
    return { ...s, p: peers({ model: better }, 'food') }; // the classifier finds another topic, so the model is asked as well
  };
  test('a bank text: masked, to all three', async () => {
    const { db, store, p } = await everybody();
    await translateTexts(db, [bank('Huur januari karin betaald door Noor en mevr. Lisa Jansen 12-09-2026 NL91ABNA0417164300 € 12,50', { known: ['Karin Zandberg'] })], opts(store, p.f));
    expect(p.sent()).toEqual([1, 1, 1]);
    const span = (n: number) => `<span translate="no">⟦${n}⟧</span>`;
    expect(p.calls.google[0].q).toEqual([`Huur januari ${span(1)} betaald door ${span(2)} en mevr. ${span(3)} € ${span(4)}`]);
    expect(p.asked[0].state).toEqual({ t0: { original: 'Huur januari betaald door en mevr. €', translated: 'Rent January paid by en mevr. €' } });
    expect(p.calls.model[0].ITEMS).toEqual([{ id: 0, ORIGINAL: 'Huur januari ⟦1⟧ betaald door ⟦2⟧ en mevr. ⟦3⟧ € ⟦4⟧', MACHINE: 'Rent January ⟦1⟧ paid by ⟦2⟧ en mevr. ⟦3⟧ € ⟦4⟧', KIND: 'tx_text' }]);
    expect(p.all()).not.toMatch(PRIVATE);
  });
  test('an order line: the product, without its number and price; a line about a person to nobody', async () => {
    const { db, store, p } = await everybody();
    await translateTexts(db, [line('Zwarte leren jas maat 52 ordernr 4821773 € 49,95'), line('Fotoboek familie Jansen'), line('Levering Dorpsstraat 5, 5280 AB Boxtel'), line('Mok Noor')], opts(store, p.f));
    expect(p.sent()).toEqual([1, 1, 1]);
    expect(p.calls.google[0].q).toEqual(['Zwarte leren jas maat 52 ordernr <span translate="no">⟦1⟧</span>']);
    expect(p.calls.model[0].ITEMS.map((i) => i.ORIGINAL)).toEqual(['Zwarte leren jas maat 52 ordernr ⟦1⟧']);
    expect(p.all()).not.toMatch(PRIVATE);
    expect(p.all()).not.toMatch(/fotoboek|levering|mok/i);
  });
  test('a receipt line: the same', async () => {
    const { db, store, p } = await everybody();
    await translateTexts(db, [line('Verse volle melk met vanille 2,49', 'receipt_line'), line('Geholpen door Lisa', 'receipt_line')], opts(store, p.f));
    expect(p.sent()).toEqual([1, 1, 1]);
    expect(p.calls.google[0].q).toEqual(['Verse volle melk met vanille <span translate="no">⟦1⟧</span>']);
    expect(p.all()).not.toMatch(PRIVATE);
    expect(p.all()).not.toMatch(/geholpen/i);
  });
  test('an agenda text: to the owner’s own model only', async () => {
    const { db, store, p } = await everybody();
    await translateTexts(db, [agenda('Gesprek met juf Marieke over Noor om 10:30')], opts(store, p.f));
    expect(p.sent()).toEqual([0, 0, 1]);
    expect(p.calls.model[0].ITEMS).toEqual([{ id: 0, ORIGINAL: 'Gesprek met juf ⟦1⟧ over ⟦2⟧ om ⟦3⟧', MACHINE: null, KIND: 'agenda_text' }]);
    expect(p.all()).not.toMatch(PRIVATE);
    expect(store.rows.map((r) => [r.origin, r.checked])).toEqual([['ai', 'polished']]);
  });
});

describe('S-6, S-15: a fixed cost paid to a person', () => {
  test('with a word no list has: to nobody, and nothing is stored, so the same text of a company still goes', async () => {
    const { db, store } = await setup({ jev: true, model: true });
    const p = peers({ model: better }, 'food');
    for (const raw of ['alimentatie sophie september', 'huur kelderbox sophie', 'huur s de wit alimentatie']) {
      const r = await translateTexts(db, [bank(raw, { known: ['Sophie de Wit'], person: true })], opts(store, p.f));
      expect([raw, r.handled, r.stored, r.stop]).toEqual([raw, 1, 0, null]);
    }
    expect([p.sent(), store.rows, await db.select().from(llmCalls)]).toEqual([[0, 0, 0], [], []]);
    await translateTexts(db, [bank('huur kelderbox sophie')], opts(store, p.f));
    expect(p.sent()[0]).toBe(1);
  });
  test('with only words of the lists and the name: sent without the name', async () => {
    const { db, store } = await setup();
    const p = peers();
    await translateTexts(db, [bank('huur september sophie de wit', { known: ['Sophie de Wit'], person: true })], opts(store, p.f));
    expect(p.calls.google[0].q).toEqual(['huur september <span translate="no">⟦1⟧</span>']);
  });
});

describe('store first, and one request per text', () => {
  test('masked, sent once, stored with its placeholders, restored per row; the same words with another date are one text', async () => {
    const { db, store } = await setup();
    const p = peers();
    const later = RENT.replace('12-09-2026', '12-10-2026');
    const r = await translateTexts(db, [bank(RENT), bank(later)], opts(store, p.f));
    expect(p.calls.google.map((c) => c.q.length)).toEqual([1]);
    expect(r).toMatchObject({ handled: 2, stored: 1, batches: 1, stop: null });
    expect(store.rows).toMatchObject([{ kind: 'tx_text', lang: 'en', sourceLang: 'nl', origin: 'machine', checked: 'ok' }]);
    const { source, tokens } = prepare('tx_text', later);
    expect(restore(r.results.get(keyOf('tx_text', source))!.text, tokens, 'en')).toBe('Rent for September 12-10-2026 NL91ABNA0417164300');
    expect(await translateTexts(db, [bank(RENT)], opts(store, p.f))).toMatchObject({ handled: 1, stored: 0, batches: 0 });
    expect(p.sent()).toEqual([1, 0, 0]);
  });
  test('an edit of the owner is given back, never sent and never replaced', async () => {
    const { db, store } = await setup();
    const p = peers();
    store.edit('tx_text', 'Huur januari', 'en', 'My rent');
    const r = await translateTexts(db, [bank('Huur januari')], opts(store, p.f));
    expect(r.results.get(keyOf('tx_text', 'Huur januari'))).toEqual({ text: 'My rent', origin: 'user' });
    expect([p.sent(), brief(store)]).toEqual([[0, 0, 0], [['Huur januari', 'My rent', 'user', 'ok']]]);
  });
  test('two runs at the same time take turns: the second finds what the first stored', async () => {
    const { db, store } = await setup();
    const p = peers();
    const [a, b] = await Promise.all([translateTexts(db, [bank('Huur januari')], opts(store, p.f)), translateTexts(db, [bank('Huur januari')], opts(store, p.f))]);
    expect([p.sent(), a.stored, b.stored]).toEqual([[1, 0, 0], 1, 0]);
  });
  test('a run that breaks does not hold up the next one', async () => {
    const { db, store } = await setup();
    const p = peers();
    const broken = { ...store, add: async () => { throw new Error('disk full'); } };
    const first = translateTexts(db, [bank('Huur januari')], opts(broken as MemoryStore, p.f));
    const second = translateTexts(db, [bank('Huur januari')], opts(store, p.f));
    await expect(first).rejects.toThrow('disk full');
    expect((await second).stored).toBe(1);
  });
  test('handled counts the leading items that are done, sent or not', async () => {
    const { db, store } = await setup();
    const f = peers({ google: { translate: english } });
    const items = [bank('€ 12,50'), line('Fotoboek familie Jansen'), bank('Huur januari'), agenda('Tandarts controle'), bank('huur oktober')];
    expect(await translateTexts(db, items, opts(store, f.f))).toMatchObject({ handled: 3, stored: 2, stop: 'no-model' });
  });
});

describe('what comes back', () => {
  test('a text that already is in the app’s language is stored as the same', async () => {
    const { db, store } = await setup();
    await translateTexts(db, [bank('monthly rent')], opts(store, peers({ google: { detect: () => 'en' } }).f));
    expect(brief(store)).toEqual([['monthly rent', 'monthly rent', 'same', 'ok']]);
  });
  test('a lost placeholder or a made-up number: stored as "none", not asked again', async () => {
    const { db, store } = await setup();
    const p = peers({ google: { translate: (h) => (h.includes('⟦') ? 'Rent' : 'Rent 950') } });
    for (let i = 0; i < 2; i++) await translateTexts(db, [bank('Huur januari 12-09-2026'), bank('huur oktober')], opts(store, p.f));
    expect(p.sent()).toEqual([1, 0, 0]);
    expect(brief(store)).toEqual([['Huur januari ⟦1⟧', 'Huur januari ⟦1⟧', 'none', 'ok'], ['huur oktober', 'huur oktober', 'none', 'ok']]);
  });
  test('a translation that shows a name goes no further: kept as doubted', async () => {
    const { db, store } = await setup({ jev: true, model: true });
    const p = peers({ google: { translate: () => 'Monthly rent for Lisa in the month of September' }, model: better });
    await translateTexts(db, [bank('Huur januari')], opts(store, p.f));
    expect([p.sent(), store.rows[0].checked]).toEqual([[1, 0, 0], 'flagged']);
  });
});

describe('quality and meaning', () => {
  const GYM = 'Maandelijkse bijdrage voor de sportschool';
  test('without the classifier a clear result is ok and a short one doubted', async () => {
    const { db, store } = await setup();
    await translateTexts(db, [bank('Huur januari'), bank(GYM)], opts(store, peers().f));
    expect(brief(store)).toEqual([['Huur januari', 'Rent January', 'machine', 'flagged'], [GYM, 'Monthly contribution for the gym', 'machine', 'ok']]);
  });
  test('the classifier agrees: ok, also when it is short', async () => {
    const { db, store } = await setup({ jev: true, model: true });
    const p = peers({ model: better });
    await translateTexts(db, [bank('Huur januari')], opts(store, p.f));
    expect([p.sent(), store.rows[0].checked]).toEqual([[1, 1, 0], 'ok']);
  });
  test('it disagrees: the model improves it', async () => {
    const { db, store } = await setup({ jev: true, model: true });
    await translateTexts(db, [bank('Huur januari')], opts(store, peers({ model: better }, 'food').f));
    expect(brief(store)).toEqual([['Huur januari', 'Rent January.', 'ai', 'polished']]);
  });
  test('an unchanged result is doubted at once; the model’s bad answer leaves the machine’s', async () => {
    const { db, store } = await setup({ jev: true, model: true });
    const p = peers({ google: { translate: (h) => h }, model: (items) => items.map((i) => ({ id: i.id, text: 'Rent 950' })) });
    await translateTexts(db, [bank('Huur januari')], opts(store, p.f));
    expect([p.sent(), brief(store)]).toEqual([[1, 0, 1], [['Huur januari', 'Huur januari', 'machine', 'flagged']]]);
  });
});

describe('no key, "As received", refusals: nothing is sent or stored', () => {
  test('without a key nobody is asked, a classifier and a model set up or not; the same with "As received"', async () => {
    const { db, store } = await setup({ google: false, jev: true, model: true });
    const p = peers({ model: better });
    const items = [bank('Huur januari'), agenda('Tandarts controle')];
    expect(await translateTexts(db, items, opts(store, p.f))).toMatchObject({ handled: 0, stored: 0, stop: 'no-key' });
    mockKeys.set('google-translate', 'G-KEY');
    await setSetting(db, 'translate.mode', 'original');
    expect(await translateTexts(db, items, opts(store, p.f))).toMatchObject({ handled: 0, stored: 0, stop: 'as-received' });
    expect([p.sent(), store.rows, await db.select().from(llmCalls)]).toEqual([[0, 0, 0], [], []]);
  });
  test.each([[429, 'rate-limit'], [403, 'auth'], [503, 'network']] as const)('HTTP %s stops with %s', async (status, stop) => {
    const { db, store } = await setup();
    const p = peers({ google: { status } });
    expect(await translateTexts(db, [bank(RENT), bank('Huur januari')], opts(store, p.f))).toMatchObject({ handled: 0, stored: 0, stop });
    expect([p.sent(), store.rows, await charsThisMonth(db, NOW), await keyState(db)]).toEqual([[1, 0, 0], [], 0, status === 403 ? 'refused' : 'works']);
  });
});

describe('the monthly stop', () => {
  test('without a model the original shows', async () => {
    const { db, store } = await setup({ jev: true });
    await addChars(db, NOW, 449_999);
    const p = peers();
    expect(await translateTexts(db, [bank(RENT)], opts(store, p.f))).toMatchObject({ handled: 0, stop: 'quota' });
    expect([p.sent(), store.rows]).toEqual([[0, 0, 0], []]);
  });
  test('with one the model translates alone', async () => {
    const { db, store } = await setup({ model: true });
    await addChars(db, NOW, 449_999);
    const p = peers({ model: better });
    expect(await translateTexts(db, [bank(RENT)], opts(store, p.f))).toMatchObject({ handled: 1, stored: 1, stop: null });
    expect([p.sent(), p.calls.model[0].ITEMS[0].MACHINE]).toEqual([[0, 0, 1], null]);
    expect(store.rows).toMatchObject([{ origin: 'ai', checked: 'polished', sourceLang: null }]);
  });
});

describe('the model alone', () => {
  test('no model: an agenda text stays as received and may be asked later', async () => {
    const { db, store } = await setup();
    const p = peers();
    expect(await translateTexts(db, [agenda('Tandarts controle')], opts(store, p.f))).toMatchObject({ handled: 0, stored: 0, stop: 'no-model' });
    expect([p.sent(), store.rows]).toEqual([[0, 0, 0], []]);
  });
  test('its request fails: nothing is stored; S-34, a number made up: left for another model; the text itself: the same', async () => {
    const { db, store } = await setup({ model: true });
    expect(await translateTexts(db, [agenda('Tandarts controle')], opts(store, away(peers().f)))).toMatchObject({ handled: 0, stored: 0, stop: 'network' });
    const some = peers({ model: (items) => items.map((i) => ({ id: i.id, text: i.ORIGINAL.startsWith('Keuring') ? 'Car check 2026' : i.ORIGINAL })) });
    expect(await translateTexts(db, [agenda('Tandarts controle'), agenda('Keuring fiets')], opts(store, some.f))).toMatchObject({ handled: 2, stored: 2, stop: null });
    expect(brief(store)).toEqual([['Tandarts controle', 'Tandarts controle', 'same', 'ok'], ['Keuring fiets', 'Keuring fiets', 'none', 'left']]);
  });
});

describe('limits', () => {
  const products = (n: number) => Array.from({ length: n }, (_v, i) => line(`Zwarte leren jas maat ${letters(i)}`));
  test('at most 100 texts a request, and maxBatches requests a run', async () => {
    const { db, store } = await setup();
    const p = peers();
    expect(await translateTexts(db, products(250), opts(store, p.f, { maxBatches: 1 }))).toMatchObject({ handled: 100, stored: 100, batches: 1, stop: null });
    expect(p.calls.google.map((c) => c.q.length)).toEqual([100]);
    expect(await translateTexts(db, products(250), opts(store, p.f))).toMatchObject({ handled: 250, stored: 150, batches: 2 });
  });
  test('at most 5,000 characters a request', async () => {
    const { db, store } = await setup();
    const p = peers();
    const long = products(30).map((x) => line(`${x.raw} ${'met lange mouwen '.repeat(20).trim()}`));
    await translateTexts(db, long, opts(store, p.f, { maxBatches: 9 }));
    expect(p.calls.google.length).toBeGreaterThan(1);
    for (const c of p.calls.google) expect(c.q.join('').length).toBeLessThanOrEqual(5000);
    expect(store.rows).toHaveLength(30);
  });
  /** Google refuses every request with this word in it. */
  const refusing = (word: RegExp, f: typeof fetch) => {
    let refused = 0;
    const g = (async (url: string, init: RequestInit) => (String(url).includes('language/translate') && word.test(String(init.body)) ? (refused++, { ok: false, status: 400, json: async () => ({ error: { message: 'Invalid Value' } }) }) : f(url, init))) as unknown as typeof fetch;
    return { g, refused: () => refused };
  };
  test('one text Google refuses is found by halving and stored as "none"; the others get their translation', async () => {
    const { db, store } = await setup();
    const p = peers();
    const { g } = refusing(/maat aai/, p.f);
    expect(await translateTexts(db, products(20), opts(store, g))).toMatchObject({ handled: 20, stored: 20, batches: 1, stop: null });
    expect(store.rows.filter((r) => r.origin === 'none').map((r) => r.source)).toEqual(['Zwarte leren jas maat aai']);
  });
  test.each([9, 100])('F2: when Google refuses everything, %s texts: one question with the constant, and nothing is written off', async (n) => {
    const { db, store } = await setup();
    const { g, refused } = refusing(/./, peers().f);
    expect(await translateTexts(db, products(n), opts(store, g))).toMatchObject({ handled: 0, stored: 0, stop: 'bad-reply' });
    expect([refused(), store.rows]).toEqual([2, []]);
  });
  test('after the time budget nobody is asked, and what Google already answered is kept', async () => {
    const { db, store } = await setup({ jev: true, model: true });
    const idle = peers({ model: better });
    expect(await translateTexts(db, [bank('Huur januari'), agenda('Tandarts controle')], opts(store, idle.f, { until: Date.now() - 1 }))).toMatchObject({ handled: 0, stored: 0, stop: 'time' });
    expect(idle.sent()).toEqual([0, 0, 0]);
    const start = Date.now();
    const p = peers({ google: { translate: (h) => { jest.spyOn(Date, 'now').mockReturnValue(start + 60_000); return english(h); } }, model: better }, 'food');
    expect(await translateTexts(db, [bank('Huur januari')], opts(store, p.f))).toMatchObject({ handled: 1, stored: 1 });
    expect([p.sent(), brief(store)]).toEqual([[1, 0, 0], [['Huur januari', 'Rent January', 'machine', 'flagged']]]);
  });
});

test('needsSending: what the word list knows, what already is in the language, what cannot be', () => {
  const T: [kind: FlowItem['kind'], raw: string, target: 'en' | 'nl' | 'ar', expected: boolean][] = [
    ['tx_text', 'Huur september', 'en', false], // a pair of the word list since the prototype shows it: never asked
    ['tx_text', 'Huur januari', 'en', true], ['tx_text', 'Boodschappen', 'en', false], ['tx_text', ' Boodschappen ', 'ar', false],
    ['tx_text', 'Huur januari', 'nl', false], ['receipt_line', 'Halfvolle melk', 'nl', false], ['order_line', 'Black coat', 'nl', true], ['agenda_text', 'Dentist checkup', 'nl', true],
    ['order_line', 'معطف أسود', 'ar', false], ['order_line', 'معطف أسود', 'en', true], ['order_line', 'معطف Black', 'ar', true], ['order_line', '12,50', 'ar', true],
  ];
  for (const [kind, raw, target, expected] of T) expect([kind, raw, target, needsSending(kind, raw, target)]).toEqual([kind, raw, target, expected]);
});
test('what needs no sending is not sent, and counts as done', async () => {
  const { db, store } = await setup({ model: true });
  const p = peers();
  expect(await translateTexts(db, [bank('Huur januari')], opts(store, p.f, { target: 'nl' }))).toMatchObject({ handled: 1, stored: 0, stop: null });
  expect(await translateTexts(db, [bank('Boodschappen')], opts(store, p.f))).toMatchObject({ handled: 1, stored: 0, stop: null });
  expect(p.sent()).toEqual([0, 0, 0]);
});

describe('repolishFlagged: doubted texts, once a model is there', () => {
  async function doubted(db: Db, store: MemoryStore) {
    await translateTexts(db, [bank('Huur januari 12-09-2026'), bank('huur oktober')], opts(store, peers().f));
    expect(store.rows.map((r) => r.checked)).toEqual(['flagged', 'flagged']);
  }
  const withModel = async (db: Db) => { mockKeys.set('deepseek', 'M-KEY'); await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' }); await switchOn(db, 'google'); };
  test('improved, or no longer offered', async () => {
    const { db, store } = await setup();
    await doubted(db, store);
    const o = (f: typeof fetch) => ({ store, target: 'en' as const, now: NOW, fetchImpl: f });
    expect(await repolishFlagged(db, o(peers({ model: better }).f))).toBe(0); // no model yet
    await withModel(db);
    const p = peers({ model: (items) => items.map((i) => ({ id: i.id, text: i.ORIGINAL.includes('⟦') ? 'Rent for September ⟦1⟧' : 'Rent 950' })) });
    expect(await repolishFlagged(db, o(p.f))).toBe(1);
    expect(p.calls.model[0].ITEMS[0]).toMatchObject({ ORIGINAL: 'Huur januari ⟦1⟧', MACHINE: 'Rent January ⟦1⟧' });
    expect(brief(store).map(([, ...r]) => r)).toEqual([['Rent for September ⟦1⟧', 'ai', 'polished'], ['rent October', 'machine', 'ok']]);
    expect(await repolishFlagged(db, o(p.f))).toBe(0);
    expect(p.sent()).toEqual([0, 0, 1]);
  });
  test('a request that fails, no key or no time left: they stay on the list', async () => {
    const { db, store } = await setup();
    await doubted(db, store);
    await withModel(db);
    const o = (f: typeof fetch, until?: number) => ({ store, target: 'en' as const, now: NOW, fetchImpl: f, until });
    await repolishFlagged(db, o(away(peers().f)));
    const p = peers({ model: better });
    await repolishFlagged(db, o(p.f, Date.now() - 1));
    mockKeys.delete('google-translate');
    await repolishFlagged(db, o(p.f));
    expect([p.sent(), store.rows.map((r) => r.checked)]).toEqual([[0, 0, 0], ['flagged', 'flagged']]);
  });
});

describe('F1: what Google was paid for is stored before anybody else is asked', () => {
  test('the app stops between Google’s answer and the model’s: nothing is lost', async () => {
    const { db, store } = await setup({ jev: true, model: true });
    let during: unknown = null;
    const p = peers({ model: (items) => { during = brief(store); return better(items); } }, 'food');
    await translateTexts(db, [bank('Huur januari')], opts(store, p.f));
    expect(during).toEqual([['Huur januari', 'Rent January', 'machine', 'flagged']]);
    expect(brief(store)).toEqual([['Huur januari', 'Rent January.', 'ai', 'polished']]);
  });
  test('a model that never answers: the run ends after 30 seconds, the next one goes on, and it is not asked again within the hour', async () => {
    const { db, store } = await setup({ model: true });
    let asked = 0;
    const p = peers();
    const f = ((url: string, init: RequestInit) => (String(url).includes(CHAT) ? (asked++, new Promise(() => undefined)) : p.f(url, init))) as unknown as typeof fetch;
    jest.useFakeTimers();
    try {
      const first = translateTexts(db, [bank('Huur januari')], opts(store, f));
      const second = translateTexts(db, [bank('huur oktober')], opts(store, f));
      await jest.advanceTimersByTimeAsync(1_000);
      expect(brief(store)).toEqual([['Huur januari', 'Rent January', 'machine', 'flagged']]);
      await jest.advanceTimersByTimeAsync(30_000);
      expect([await first, await second]).toMatchObject([{ handled: 1, stored: 1 }, { handled: 1, stored: 1 }]);
    } finally {
      jest.useRealTimers();
    }
    expect([asked, store.rows.map((r) => r.checked)]).toEqual([1, ['flagged', 'flagged']]);
    expect(await translateTexts(db, [agenda('Tandarts controle')], opts(store, f))).toMatchObject({ handled: 0, stop: 'silent' });
    expect(asked).toBe(1);
    const awake = peers({ model: better });
    expect(await translateTexts(db, [agenda('Tandarts controle')], opts(store, awake.f, { now: new Date('2026-10-10T10:01:00Z') }))).toMatchObject({ handled: 1, stored: 1, stop: null });
  });
});

describe('F2: a good text is never written off', () => {
  test('an answer of Google that cannot be read is no refused text: nothing is stored, and it is asked once', async () => {
    const { db, store } = await setup();
    let asked = 0;
    const f = (async () => { asked++; return { ok: true, status: 200, json: async () => ({ data: {} }) }; }) as unknown as typeof fetch;
    expect(await translateTexts(db, [bank('Huur januari'), bank('huur oktober')], opts(store, f))).toMatchObject({ handled: 0, stored: 0, stop: 'network' });
    expect([asked, store.rows]).toEqual([1, []]);
  });
  test('a text the model leaves out of its answer is asked again by itself; left out then too: left for another model', async () => {
    const { db, store } = await setup({ model: true });
    const p = peers({ model: (items) => (items.length > 1 ? better(items.slice(0, 1)) : items[0].ORIGINAL.startsWith('Keuring') ? [] : better(items)) });
    const r = await translateTexts(db, [agenda('Tandarts controle'), agenda('Gesprek school'), agenda('Keuring fiets')], opts(store, p.f));
    expect(p.calls.model.map((c) => c.ITEMS.length)).toEqual([3, 1, 1]);
    expect([r.handled, r.stop, store.rows.map((x) => [x.source, x.origin, x.checked])]).toEqual([3, null, [['Gesprek school', 'ai', 'polished'], ['Tandarts controle', 'ai', 'polished'], ['Keuring fiets', 'none', 'left']]]);
  });
});

describe('F3: an answer of the model that is no JSON', () => {
  test('the texts are halved once and then left for a later version: the next run asks nothing', async () => {
    const { db, store } = await setup({ model: true });
    const p = peers({ model: () => 'garbage' });
    expect(await translateTexts(db, visits(10), opts(store, p.f))).toMatchObject({ handled: 10, stored: 10, stop: null });
    const asked = p.calls.model.length;
    expect(asked).toBe(6); // three requests; the model layer asks each one twice
    expect(new Set(store.rows.map((r) => `${r.origin} ${r.checked}`))).toEqual(new Set(['none left']));
    await translateTexts(db, visits(10), opts(store, p.f));
    expect(p.calls.model.length).toBe(asked);
  });
  test('one text that breaks the answer costs its half, not the others', async () => {
    const { db, store } = await setup({ model: true });
    const p = peers({ model: (items) => (items.some((i) => i.ORIGINAL.endsWith('aaa')) ? 'garbage' : better(items)) });
    await translateTexts(db, visits(8), opts(store, p.f));
    expect(store.rows.map((r) => r.checked)).toEqual([...Array(4).fill('left'), ...Array(4).fill('polished')]);
  });
  test('doubted texts too: Google’s translation stays, and nobody asks again', async () => {
    const { db, store } = await setup();
    await translateTexts(db, [bank('Huur januari 12-09-2026'), bank('huur oktober')], opts(store, peers().f));
    mockKeys.set('deepseek', 'M-KEY');
    await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
    await switchOn(db, 'google');
    const p = peers({ model: () => 'garbage' });
    for (let i = 0; i < 2; i++) expect(await repolishFlagged(db, { store, target: 'en', now: NOW, fetchImpl: p.f })).toBe(0);
    expect([p.calls.model.length, store.rows.map((r) => [r.origin, r.checked])]).toEqual([6, [['machine', 'left'], ['machine', 'left']]]);
  });
  test('requests to the model are small: 25 texts and 1,500 characters', async () => {
    const { db, store } = await setup({ model: true });
    const p = peers({ model: better });
    await translateTexts(db, visits(60), opts(store, p.f));
    expect(p.calls.model.map((c) => c.ITEMS.length)).toEqual([25, 25, 10]);
    const long = Array.from({ length: 8 }, (_v, i) => agenda(`Controle ${letters(i)} ${'neem een pasje mee '.repeat(20).trim()}`));
    const q = peers({ model: better });
    await translateTexts(db, long, opts(store, q.f, { maxBatches: 9 }));
    for (const c of q.calls.model) expect(c.ITEMS.reduce((n: number, i: { ORIGINAL: string }) => n + i.ORIGINAL.length, 0)).toBeLessThanOrEqual(1500);
    expect(store.rows).toHaveLength(68);
  });
});

describe('F4 and errors', () => {
  test('an edit the owner makes during a run is given back', async () => {
    const { db, store } = await setup({ jev: true, model: true });
    const key = keyOf('tx_text', 'Huur januari');
    const early = peers({ google: { translate: (h) => { store.edit('tx_text', 'Huur januari', 'en', 'My rent'); return english(h); } } });
    expect((await translateTexts(db, [bank('Huur januari')], opts(store, early.f))).results.get(key)).toEqual({ text: 'My rent', origin: 'user' });
    const other = mirroredStore(makeTestDb().db);
    const late = peers({ model: (items) => { other.edit('tx_text', 'Huur januari', 'en', 'My rent'); return better(items); } }, 'food');
    expect((await translateTexts(db, [bank('Huur januari')], opts(other, late.f))).results.get(key)).toEqual({ text: 'My rent', origin: 'user' });
  });
  test('a database error does not carry the texts along', async () => {
    const { db, store } = await setup();
    const e = Object.assign(new Error('Failed query: insert into t\nparams: Huur januari'), { name: 'DrizzleQueryError', cause: new Error('disk full') });
    const broken = { ...store, add: async () => { throw e; } } as MemoryStore;
    const said = await translateTexts(db, [bank('Huur januari')], opts(broken, peers().f)).catch((x: unknown) => String(x));
    expect(said).toContain('disk full');
    expect(said).not.toContain('Huur');
  });
});

const again = (store: MemoryStore, f: typeof fetch) => ({ store, target: 'en' as const, now: NOW, fetchImpl: f });
describe('F5: a text the owner’s provider refuses', () => {
  /** The provider refuses every request with this in it. */
  const refusing = (word: RegExp, f: typeof fetch, status: number) => {
    let refused = 0;
    const g = ((url: string, init: RequestInit) => (String(url).includes(CHAT) && word.test(String(init.body)) ? (refused++, Promise.resolve({ ok: false, status, text: async () => 'Content not allowed' })) : f(url, init))) as unknown as typeof fetch;
    return { g, refused: () => refused };
  };
  test.each([400, 413, 422])('HTTP %s for an agenda text: it is left with its half, and what stands behind it is translated', async (status) => {
    const { db, store } = await setup({ model: true });
    const { g, refused } = refusing(/Controle aaa/, peers({ model: better }).f, status);
    expect(await translateTexts(db, visits(30), opts(store, g))).toMatchObject({ handled: 30, stored: 30, stop: null });
    expect([marks(store), refused()]).toEqual([{ 'none left': 13, 'ai polished': 17 }, 2]);
    await translateTexts(db, visits(30), opts(store, g));
    expect(refused()).toBe(2);
  });
  test.each([400, 413, 422])('HTTP %s for a doubted text: the same, and Google’s translation stays', async (status) => {
    const { db, store } = await setup({ model: true });
    await doubt(store, 30);
    const { g, refused } = refusing(/maat aaa/, peers({ model: better }).f, status);
    expect(await repolishFlagged(db, again(store, g))).toBe(17);
    expect([marks(store), refused()]).toEqual([{ 'machine left': 13, 'ai polished': 17 }, 2]);
    expect(await repolishFlagged(db, again(store, g))).toBe(0);
    expect(refused()).toBe(2);
  });
  test.each([[401, 'refused', 1], [402, 'refused', 1], [404, 'refused', 1], [429, 'network', 2], [500, 'network', 2]] as const)('HTTP %s is no word about a text (%s): nothing is left or stored', async (status, stop, asked) => {
    const { db, store } = await setup({ model: true });
    const { g, refused } = refusing(/./, peers().f, status);
    expect(await translateTexts(db, visits(3), opts(store, g))).toMatchObject({ handled: 0, stored: 0, stop });
    await doubt(store, 3);
    expect(await repolishFlagged(db, again(store, g))).toBe(0);
    expect([marks(store), refused()]).toEqual([{ 'machine flagged': 3 }, asked]);
  });
});

describe('F6: a habit of the model costs no text', () => {
  test('row numbers written as text are read', async () => {
    const { db, store } = await setup({ model: true });
    await doubt(store, 3);
    const p = peers({ model: (items) => better(items).map((r) => ({ ...r, id: String(r.id) })) as never });
    expect(await translateTexts(db, visits(7), opts(store, p.f))).toMatchObject({ handled: 7, stored: 7, stop: null });
    expect(await repolishFlagged(db, again(store, p.f))).toBe(3);
    expect([p.sent(), marks(store)]).toEqual([[0, 0, 2], { 'ai polished': 10 }]);
  });
  test('an empty answer: five texts a run are asked by themselves, and left out alone they are left, never "none" and ok', async () => {
    const { db, store } = await setup({ model: true });
    const p = peers({ model: () => [] });
    expect(await translateTexts(db, visits(7), opts(store, p.f))).toMatchObject({ handled: 5, stored: 5, stop: null });
    expect([p.calls.model.map((c) => c.ITEMS.length), marks(store)]).toEqual([[7, 1, 1, 1, 1, 1], { 'none left': 5 }]);
    expect(await translateTexts(db, visits(7), opts(store, p.f))).toMatchObject({ handled: 7, stored: 2 });
    await translateTexts(db, visits(7), opts(store, p.f));
    expect([p.calls.model.length, marks(store)]).toEqual([9, { 'none left': 7 }]);
  });
  test('a doubted text it leaves out right after Google stays doubted, for the next time', async () => {
    const { db, store } = await setup({ jev: true, model: true });
    await translateTexts(db, [bank('Huur januari')], opts(store, peers({ model: () => [] }, 'food').f));
    expect(marks(store)).toEqual({ 'machine flagged': 1 });
  });
  test('a doubted text it leaves out is left, not settled', async () => {
    const { db, store } = await setup({ model: true });
    await doubt(store, 3);
    const p = peers({ model: (items) => better(items.slice(0, 1)) });
    expect(await repolishFlagged(db, again(store, p.f))).toBe(1);
    expect(marks(store)).toEqual({ 'ai polished': 1, 'machine left': 2 });
    expect(await repolishFlagged(db, again(store, p.f))).toBe(0);
    expect(p.calls.model).toHaveLength(1);
  });
});

describe('F7: what a model left is offered to another one', () => {
  const garbage = () => peers({ model: () => 'garbage' });
  /** Two agenda texts and two of Google's translations the model `m` could not answer for. */
  async function left() {
    const s = await setup({ model: true });
    await doubt(s.store, 2);
    await translateTexts(s.db, visits(2), opts(s.store, garbage().f));
    await repolishFlagged(s.db, again(s.store, garbage().f));
    expect([marks(s.store), new Set(s.store.rows.map((r) => r.leftBy))]).toEqual([{ 'machine left': 2, 'none left': 2 }, new Set(['translate@v2|deepseek|m'])]);
    return s;
  }
  const CHANGES: [string, (db: Db) => unknown, string][] = [
    ['another model', (db) => setTaskConfig(db, 'default', { ...MODEL, model: 'm2' }), 'translate@v2|deepseek|m2'],
    ['the same model of another provider', (db) => setTaskConfig(db, 'default', { ...MODEL, providerId: 'custom' }), 'translate@v2|custom|m'],
    ['a new version of the prompt', () => jest.replaceProperty(TRANSLATE_PROMPT, 'version', 'translate@v3' as never), 'translate@v3|deepseek|m'],
  ];
  test.each(CHANGES)('%s: asked again and translated, the owner’s edit apart', async (_name, change) => {
    const { db, store } = await left();
    store.edit('agenda_text', 'Controle aaa', 'en', 'My checkup');
    const ids = store.rows.map((r) => r.id);
    const p = peers({ model: better });
    await translateTexts(db, visits(2), opts(store, p.f));
    expect([await repolishFlagged(db, again(store, p.f)), p.sent()]).toEqual([0, [0, 0, 0]]); // the same model: not again
    await change(db);
    await switchOn(db, 'google');
    const r = await translateTexts(db, [line('Zwarte jas maat aaa'), ...visits(2)], opts(store, p.f)); // the line has Google's translation: not asked there again
    expect(r).toMatchObject({ handled: 3, stored: 1, stop: null });
    expect([...r.results.values()]).toEqual([{ text: 'Black coat size aaa', origin: 'machine' }, { text: 'My checkup', origin: 'user' }, { text: 'Controle aab.', origin: 'ai' }]);
    expect(await repolishFlagged(db, again(store, p.f))).toBe(2);
    expect([p.sent(), marks(store)]).toEqual([[0, 0, 2], { 'ai polished': 3, 'user ok': 1 }]);
    expect(store.rows.map((x) => [x.id, x.leftBy])).toEqual(ids.map((id) => [id, null]));
  });
  test.each(CHANGES)('%s that cannot answer either: left again, by the new one', async (_name, change, by) => {
    const { db, store } = await left();
    await change(db);
    await switchOn(db, 'google');
    const p = garbage();
    for (let i = 0; i < 2; i++) {
      await translateTexts(db, visits(2), opts(store, p.f));
      await repolishFlagged(db, again(store, p.f));
    }
    expect([p.calls.model.length, marks(store), new Set(store.rows.map((r) => r.leftBy))]).toEqual([12, { 'machine left': 2, 'none left': 2 }, new Set([by])]);
  });
  test('one that cannot be reached changes nothing: they are offered at the next run', async () => {
    const { db, store } = await left();
    await setTaskConfig(db, 'default', { ...MODEL, model: 'm2' });
    await switchOn(db, 'google');
    expect(await translateTexts(db, visits(2), opts(store, away(peers().f)))).toMatchObject({ handled: 0, stored: 0, stop: 'network' });
    await repolishFlagged(db, again(store, away(peers().f)));
    expect(marks(store)).toEqual({ 'machine left': 2, 'none left': 2 });
    const p = peers({ model: better });
    expect(await translateTexts(db, visits(2), opts(store, p.f))).toMatchObject({ handled: 2, stored: 2, stop: null });
  });
  test('without a model they stay as they are and count as done', async () => {
    const { db, store } = await left();
    await setSetting(db, 'ai.default', null);
    const p = peers();
    expect(await translateTexts(db, visits(2), opts(store, p.f))).toMatchObject({ handled: 2, stored: 0, stop: null });
    expect([await repolishFlagged(db, again(store, p.f)), p.sent()]).toEqual([0, [0, 0, 0]]);
  });
});

test.each(['["Noor de Wit","Emr', '{"a":"Noor"}', '[1,"Noor"]'])('S-32: a list of names nobody can read stops everything: %s', async (value) => {
  const { db, store } = await setup({ jev: true, model: true });
  await db.insert(settings).values({ key: 'translate.names', value, updatedAt: 't' });
  await doubt(store, 1);
  log.clear();
  const p = peers({ model: better });
  expect(await translateTexts(db, [bank('Huur januari'), line('Mok Noor'), agenda('Tandarts controle')], opts(store, p.f))).toMatchObject({ handled: 0, stored: 0, stop: 'names' });
  expect(await repolishFlagged(db, again(store, p.f))).toBe(0);
  expect([p.sent(), marks(store)]).toEqual([[0, 0, 0], { 'machine flagged': 1 }]);
  expect(JSON.stringify(log.entries())).toContain('translate.names unreadable');
  expect(JSON.stringify(log.entries())).not.toMatch(/noor|emr|mok|huur/i);
  await setSetting(db, 'translate.names', ['Noor de Wit', 'Emre']);
  expect(await translateTexts(db, [bank('Huur januari')], opts(store, p.f))).toMatchObject({ handled: 1, stored: 1, stop: null });
});

test('S-34: an answer that lost a placeholder is left too, and another model gets the text', async () => {
  const { db, store } = await setup({ model: true });
  const item = agenda('Gesprek met juf Marieke');
  const p = peers({ model: (items) => items.map((i) => ({ id: i.id, text: 'Talk with teacher' })) });
  for (let i = 0; i < 2; i++) await translateTexts(db, [item], opts(store, p.f));
  expect([p.sent(), brief(store)]).toEqual([[0, 0, 1], [['Gesprek met juf ⟦1⟧', 'Gesprek met juf ⟦1⟧', 'none', 'left']]]);
  await setTaskConfig(db, 'default', { ...MODEL, model: 'm2' });
  await translateTexts(db, [item], opts(store, peers({ model: better }).f));
  expect(marks(store)).toEqual({ 'ai polished': 1 });
});

describe('S-36: what a model left while Google had stopped for the month', () => {
  const texts = [bank('Huur januari'), bank('huur oktober')];
  const day = (iso: string) => ({ now: new Date(`${iso}T09:00:00Z`) });
  const garbage = () => peers({ model: () => 'garbage' });
  /** Left on 10 October. */
  async function left() {
    const s = await setup({ model: true });
    await addChars(s.db, NOW, 449_999);
    const p = garbage();
    expect(await translateTexts(s.db, texts, opts(s.store, p.f))).toMatchObject({ handled: 2, done: [null, null] });
    expect([p.calls.google.length, marks(s.store)]).toEqual([0, { 'none left': 2 }]);
    return s;
  }
  test('not again in that month; in the next one Google gets it, and the rows get its translation', async () => {
    const { db, store } = await left();
    const p = garbage();
    await translateTexts(db, texts, opts(store, p.f, day('2026-10-31')));
    expect(p.sent()).toEqual([0, 0, 0]);
    const r = await translateTexts(db, texts, opts(store, p.f, day('2026-11-01')));
    expect(p.calls.google.map((c) => c.q)).toEqual([['Huur januari', 'huur oktober']]);
    expect(r).toMatchObject({ handled: 2, stored: 2, stop: null, done: ['Huur januari', 'huur oktober'] });
    expect(store.rows.map((x) => [x.id, x.text, x.origin])).toEqual([[1, 'Rent January', 'machine'], [2, 'rent October', 'machine']]);
  });
  test('the owner took the model away: Google gets it all the same', async () => {
    const { db, store } = await left();
    await setSetting(db, 'ai.default', null);
    await switchOn(db, 'google');
    const p = peers();
    await translateTexts(db, texts, opts(store, p.f, day('2026-11-02')));
    expect([p.sent(), marks(store)]).toEqual([[1, 0, 0], { 'machine flagged': 2 }]);
  });
  test('Google has stopped in the next month too: the model is asked once more, and then not until the month after', async () => {
    const { db, store } = await left();
    await addChars(db, day('2026-11-02').now, 449_999);
    const p = garbage();
    await translateTexts(db, texts, opts(store, p.f, day('2026-11-02')));
    const asked = p.calls.model.length;
    expect(asked).toBeGreaterThan(0);
    await translateTexts(db, texts, opts(store, p.f, day('2026-11-03')));
    expect([p.calls.model.length, p.calls.google.length, marks(store)]).toEqual([asked, 0, { 'none left': 2 }]);
  });
  test('an agenda text waits for another model, whatever the month', async () => {
    const { db, store } = await setup({ model: true });
    await translateTexts(db, visits(1), opts(store, garbage().f));
    const p = garbage();
    await translateTexts(db, visits(1), opts(store, p.f, day('2026-11-02')));
    expect(p.sent()).toEqual([0, 0, 0]);
  });
});

test('done: per text what a caller can remember; nothing for what is still open', async () => {
  const { db, store } = await setup();
  const items = [bank('€ 12,50'), bank('Boodschappen'), bank('Huur januari 12-09-2026'), bank('alimentatie sophie september', { known: ['Anna Bakker'], person: true }), agenda('Tandarts controle'), bank('huur oktober')];
  expect((await translateTexts(db, items, opts(store, peers().f))).done).toEqual(['', '', 'Huur januari ⟦1⟧', '', null, 'huur oktober']);
  expect((await translateTexts(db, [...items, bank('Huur november')], opts(store, peers({ google: { status: 503 } }).f))).done).toEqual(['', '', 'Huur januari ⟦1⟧', '', null, 'huur oktober', null]);
  await setSetting(db, 'translate.names', 7);
  expect((await translateTexts(db, items.slice(0, 2), opts(store, peers().f))).done).toEqual([null, null]);
});

test('a long list is masked in parts, so the screen can answer in between', async () => {
  const { db, store } = await setup();
  let turns = 0;
  let running = true;
  const tick = () => { if (running) { turns++; setImmediate(tick); } };
  setImmediate(tick);
  await translateTexts(db, Array.from({ length: 200 }, (_v, i) => bank(`Huur januari ${i}`)), opts(store, peers().f));
  running = false;
  expect(turns).toBeGreaterThanOrEqual(9);
});

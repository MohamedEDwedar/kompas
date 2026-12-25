import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { llmCalls, settings, shareMembers } from '@/data/schema';
import { fakeClassifierFetch, type FakeRequest } from '@/integrations/classifier/testing';
import { setTaskConfig } from '@/integrations/model';
import { log } from '@/lib/log';
import { newCalls, translateFetch, type Fakes } from '@/test-utils/translateFetch';
import { switchOn } from '@/test-utils/translationOn';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockKeys.get(id) ?? null,
  setApiKey: async (id: string, key: string | null) => { if (key) mockKeys.set(id, key); else mockKeys.delete(id); },
}));
import { modelState, packed, send, testKey, type Outgoing } from '../gate';
import { keyState, setKeyState } from '../keys';
import { prepare, toWire } from '../mask';
import { addChars, charsThisMonth } from '../usage';

// The one way out: every request with an incoming text, to Google, the classifier and the owner's model, goes through
// send(). These tests read what each of the three really received.
const NOW = new Date('2026-10-10T09:00:00Z');
const RECEIVERS = ['google', 'classifier', 'model'] as const;

/** All three receivers in one fetch, each keeping what it was sent. */
function peers(fakes: Fakes = {}) {
  const calls = newCalls();
  const asked: FakeRequest[] = [];
  const f = fakeClassifierFetch((req) => { asked.push(req); return Object.fromEntries(Object.keys(req.questions).map((id) => [id, { choice: 'housing', confidence: 0.95 }])); }, translateFetch(fakes, calls));
  return { f, calls, asked, requests: () => calls.google.length + asked.length + calls.model.length, all: () => JSON.stringify([calls, asked]) };
}
async function ready() {
  const { db } = makeTestDb();
  mockKeys.clear();
  for (const id of ['google-translate', 'typesafe', 'deepseek']) mockKeys.set(id, `key-of-${id}`);
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  await setKeyState(db, 'works');
  await switchOn(db, 'google'); // the engine that uses all three; the owner's model alone: ownModel.test.ts
  return db;
}
type Item = Outgoing & { machine: string };
const text = (source: string, over: Partial<Item> = {}): Item => ({ kind: 'tx_text', source, known: [], person: false, listed: true, machine: 'Rent September', ...over }) as Item;
type Db = Awaited<ReturnType<typeof ready>>;
const sendTo = (db: Db, to: (typeof RECEIVERS)[number], items: Item[], f: typeof fetch) => {
  const o = { target: 'en' as const, now: NOW, fetchImpl: f };
  return to === 'google' ? send(db, 'google', items, o) : to === 'classifier' ? send(db, 'classifier', items, o) : send(db, 'model', items, o);
};

test('what each of the three receives', async () => {
  const db = await ready();
  const p = peers({ google: { translate: (h) => h.replace('Huur september', 'Rent September') }, model: (items) => items.map((i) => ({ id: i.id, text: 'Rent for September ⟦1⟧' })) });
  const { source } = prepare('tx_text', 'Huur september 12-09-2026');
  const item = text(source, { machine: 'Rent September ⟦1⟧' });
  const o = { target: 'en' as const, now: NOW, fetchImpl: p.f };
  expect(await send(db, 'google', [item], o)).toEqual({ stop: null, withheld: [], answers: [{ text: 'Rent September ⟦1⟧', detected: 'nl' }] });
  expect(await send(db, 'classifier', [item], o)).toEqual({ stop: null, withheld: [], answers: [true] });
  expect(await send(db, 'model', [item], o)).toEqual({ stop: null, withheld: [], answers: ['Rent for September ⟦1⟧'] });
  expect(p.calls.google.map((c) => [c.q, c.target])).toEqual([[['Huur september <span translate="no">⟦1⟧</span>'], 'en']]);
  expect(p.asked.map((r) => r.state)).toEqual([{ t0: { original: 'Huur september', translated: 'Rent September' } }]);
  expect(p.calls.model.map((c) => c.ITEMS)).toEqual([[{ id: 0, ORIGINAL: 'Huur september ⟦1⟧', MACHINE: 'Rent September ⟦1⟧', KIND: 'tx_text' }]]);
});

describe.each(RECEIVERS)('to %s', (to) => {
  test('without a saved key, with a refused one, with one no test worked with, or "As received": no request', async () => {
    const db = await ready();
    const p = peers();
    mockKeys.delete('google-translate');
    expect(await sendTo(db, to, [text('Huur september')], p.f)).toEqual({ stop: 'no-key', withheld: [], answers: [null] });
    mockKeys.set('google-translate', 'k');
  await setKeyState(db, 'works');
    await setKeyState(db, 'refused');
    expect((await sendTo(db, to, [text('Huur september')], p.f)).stop).toBe('no-key');
    await setKeyState(db, 'new');
    expect((await sendTo(db, to, [text('Huur september')], p.f)).stop).toBe('no-key');
    await setKeyState(db, 'works');
    await setSetting(db, 'translate.mode', 'original');
    expect((await sendTo(db, to, [text('Huur september')], p.f)).stop).toBe('as-received');
    expect(p.requests()).toBe(0);
    expect(await db.select().from(llmCalls)).toEqual([]);
  });

  test('a text that still holds something private is withheld, whoever made it; the others go; the log holds numbers only', async () => {
    const db = await ready();
    const p = peers();
    log.clear();
    const items = [text('Huur september'), text('Huur september S. de Boer'), text('boete 1200'), text('cadeau lisa', { known: ['Lisa Jansen'] }), text('naar NL91ABNA0417164300'), text('Contributie sportclub')];
    const r = await sendTo(db, to, items, p.f);
    expect(r.withheld).toEqual([1, 2, 3, 4]);
    expect((r.answers as unknown[]).map((a) => a === null)).toEqual([to === 'model', true, true, true, true, to === 'model']); // this model answers nothing
    expect(p.requests()).toBe(1);
    expect(p.all()).toContain('Contributie sportclub');
    expect(p.all()).not.toMatch(/Boer|1200|lisa|Jansen|NL91/i);
    expect(log.entries().filter((e) => e.msg === 'translate.withheld').map((e) => e.data)).toEqual([{ to, count: 4 }]);
  });

  test('a text with nothing to translate, or too long, is withheld; when nothing is left there is no request', async () => {
    const db = await ready();
    const p = peers();
    expect(await sendTo(db, to, [text('⟦1⟧ ⟦2⟧'), text('huur '.repeat(101).trim()), text('')], p.f)).toEqual({ stop: null, withheld: [0, 1, 2], answers: [null, null, null] });
    expect(p.requests()).toBe(0);
  });

  test('an agenda text goes to the owner’s own model only', async () => {
    const db = await ready();
    const p = peers();
    const r = await sendTo(db, to, [text('Tandarts controle', { kind: 'agenda_text' })], p.f);
    expect([r.withheld, p.requests()]).toEqual(to === 'model' ? [[], 1] : [[0], 0]);
  });
});

test('the machine’s result is checked as well: a name Google gave a capital stops the text', async () => {
  const db = await ready();
  const p = peers();
  for (const to of ['classifier', 'model'] as const) {
    const r = await sendTo(db, to, [text('Huur september', { machine: 'Rent September Lisa' }), text('Huur september', { machine: 'Rent 950' }), text('Huur', { machine: 'Rent for sara', known: ['Sara'] })], p.f);
    expect(r.withheld).toEqual([0, 1, 2]);
  }
  expect(p.requests()).toBe(0);
});
test('an ordinary result is not held for its first word, its capitals or a word behind a title', async () => {
  const db = await ready();
  const p = peers();
  const machines = ['Contribution ⟦1⟧', 'Daycare', 'RENT AND SERVICE', 'Dentist checkup', 'إيجار سبتمبر ⟦1⟧', 'Mrs. ⟦1⟧ rent'];
  const r = await sendTo(db, 'model', machines.map((machine) => text('Huur september ⟦1⟧', { machine })), p.f);
  expect(r.withheld).toEqual([]);
});

describe('Google: costs and refusals', () => {
  const wire = toWire('Huur september ⟦1⟧').length;
  const one = [text('Huur september ⟦1⟧')];
  const o = (f: typeof fetch) => ({ target: 'en' as const, now: NOW, fetchImpl: f });
  test('a request counts its characters, markup included', async () => {
    const db = await ready();
    await send(db, 'google', one, o(peers().f));
    expect(await charsThisMonth(db, NOW)).toBe(wire);
  });
  test('at the monthly stop Google gets nothing; the other two still may', async () => {
    const db = await ready();
    const p = peers();
    await addChars(db, NOW, 450_000 - wire + 1);
    expect(await send(db, 'google', one, o(p.f))).toEqual({ stop: 'quota', withheld: [], answers: [null] });
    expect(p.requests()).toBe(0);
    expect((await send(db, 'classifier', one, o(p.f))).stop).toBeNull();
  });
  test('a timeout and an answer that cannot be read count too: Google may have billed them', async () => {
    const db = await ready();
    jest.useFakeTimers();
    try {
      const hang = ((_u: string, init: RequestInit) => new Promise((_res, rej) => { init.signal?.addEventListener('abort', () => rej(new Error('aborted'))); })) as unknown as typeof fetch;
      const p = send(db, 'google', one, o(hang));
      await jest.advanceTimersByTimeAsync(10_000);
      expect((await p).stop).toBe('network');
    } finally {
      jest.useRealTimers();
    }
    expect(await charsThisMonth(db, NOW)).toBe(wire);
    const odd = (async () => ({ ok: true, status: 200, json: async () => ({ data: {} }) })) as unknown as typeof fetch;
    expect((await send(db, 'google', one, o(odd))).stop).toBe('network');
    expect(await charsThisMonth(db, NOW)).toBe(2 * wire);
  });
  test('no network and a refusal cost nothing', async () => {
    const db = await ready();
    const offline = (async () => { throw new TypeError('Network request failed'); }) as unknown as typeof fetch;
    expect((await send(db, 'google', one, o(offline))).stop).toBe('network');
    expect((await send(db, 'google', one, o(peers({ google: { status: 403, message: 'Daily Limit Exceeded' } }).f))).stop).toBe('rate-limit');
    expect((await send(db, 'google', one, o(peers({ google: { status: 400, message: 'Invalid Value' } }).f))).stop).toBe('bad-reply');
    expect([await charsThisMonth(db, NOW), await keyState(db)]).toEqual([0, 'works']);
  });
  test('a refused key is remembered, and then nothing goes to anyone', async () => {
    const db = await ready();
    const p = peers({ google: { status: 403, message: 'API key not valid.' } });
    expect((await send(db, 'google', one, o(p.f))).stop).toBe('auth');
    expect(await keyState(db)).toBe('refused');
    for (const to of RECEIVERS) expect((await sendTo(db, to, one, p.f)).stop).toBe('no-key');
    expect(p.requests()).toBe(1);
  });
  test('an answer that lost a placeholder or made up a number is no text', async () => {
    const db = await ready();
    const p = peers({ google: { translate: (h) => (h.includes('⟦') ? 'Rent September' : 'Rent September € 950') } });
    expect((await send(db, 'google', [...one, text('Huur september')], o(p.f))).answers).toEqual([{ text: null, detected: 'nl' }, { text: null, detected: 'nl' }]);
  });
});

test('no classifier or no model set up: no answer, no request', async () => {
  const db = await ready();
  const p = peers();
  mockKeys.delete('typesafe');
  await setSetting(db, 'ai.default', null);
  await switchOn(db, 'google');
  for (const to of ['classifier', 'model'] as const) expect(await sendTo(db, to, [text('Huur september')], p.f)).toEqual({ stop: null, withheld: [], answers: [null] });
  expect(p.requests()).toBe(0);
});

describe('S-14: the names that never leave are read here, not left to the caller', () => {
  test.each(RECEIVERS)('to %s: a household member and a name from the settings, with an empty list from the caller', async (to) => {
    const db = await ready();
    const p = peers();
    // Names that are words of the lists as well, so nothing but the names can stop them.
    await db.insert(shareMembers).values([
      { id: 'a', name: 'Karin School', color: 'c1', publicKey: 'k', joinedAt: 't' },
      { id: 'b', name: 'Kerst', color: 'c2', publicKey: 'k', joinedAt: 't', removedAt: 't' }, // left the household: still a person
    ]);
    await setSetting(db, 'translate.names', ['Noor de Week']);
    const items = [text('cadeau school'), text('cadeau kerst'), text('huur week'), text('Mok noor', { kind: 'order_line' }), text('huur bank', { known: ['Karel Bank'] }), text('Huur september')];
    expect((await sendTo(db, to, items, p.f)).withheld).toEqual([0, 1, 2, 3, 4]);
    expect([p.requests(), p.all().match(/cadeau (?:school|kerst)|huur (?:week|bank)|mok noor/gi)]).toEqual([1, null]);
  });
  test('a setting that holds no names stops nothing and breaks nothing', async () => {
    const db = await ready();
    for (const value of [null, '', [], [' ']]) {
      await setSetting(db, 'translate.names', value);
      expect((await sendTo(db, 'google', [text('Huur september')], peers().f)).withheld).toEqual([]);
    }
  });
  test('the names are known to the check of the translation too', async () => {
    const db = await ready();
    await setSetting(db, 'translate.names', ['Noor']);
    expect((await sendTo(db, 'model', [text('Huur september', { machine: 'rent for noor' })], peers().f)).withheld).toEqual([0]);
  });
});

test.each(RECEIVERS)('S-15, to %s: a payment to a person goes only when no word was held back for being in no list', async (to) => {
  const db = await ready();
  const p = peers();
  const of = (raw: string, person: boolean) => { const { source, listed } = prepare('tx_text', raw); return text(source, { person, listed }); };
  const r = await sendTo(db, to, [of('huur sophie september', true), of('huur sophie september', false), of('Huur september', true)], p.f);
  expect(r.withheld).toEqual([0]);
  // @ts-expect-error who was paid cannot be left out
  const forgotten: Outgoing = { kind: 'tx_text', source: 'Huur september', known: [], listed: false };
  expect((await sendTo(db, to, [{ ...forgotten, machine: 'Rent' }], p.f)).withheld).toEqual([0]);
});

test('M10: when the counter cannot be written, the answer that was paid for is kept', async () => {
  const { raw, db } = makeTestDb();
  mockKeys.clear();
  mockKeys.set('google-translate', 'k');
  await setKeyState(db, 'works');
  await switchOn(db, 'google');
  log.clear();
  const p = peers({ google: { translate: (h) => { raw.exec('alter table settings rename to settings_gone'); return h.replace('Huur september', 'Rent September'); } } });
  const r = await send(db, 'google', [text('Huur september')], { target: 'en', now: NOW, fetchImpl: p.f });
  expect([r.stop, r.answers]).toEqual([null, [{ text: 'Rent September', detected: 'nl' }]]);
  expect(log.entries().some((e) => e.msg === 'translate.count failed')).toBe(true);
});

test('what the model did not say is told from what nobody can use', async () => {
  const db = await ready();
  const items = [text('Huur september S. de Boer'), text('Huur september'), text('huur oktober')];
  const o = (f: typeof fetch) => ({ target: 'en' as const, now: NOW, fetchImpl: f });
  const nothing = { stop: null, withheld: [0], answers: [null, null, null] };
  expect(await send(db, 'model', items, o(peers({ model: () => 'garbage' }).f))).toEqual({ ...nothing, failed: 'unreadable' });
  expect(await send(db, 'model', items, o((async () => { throw new TypeError('offline'); }) as unknown as typeof fetch))).toEqual({ ...nothing, failed: 'no-answer' });
  expect(await send(db, 'model', items, o(peers({ model: () => [{ id: 0, text: 'Rent 950' }] }).f))).toEqual({ ...nothing, missing: [2] });
});
test('a model that does not answer in time is left alone for an hour; an ordinary failure is not remembered', async () => {
  const db = await ready();
  const signals: AbortSignal[] = [];
  const hang = ((_u: string, init: RequestInit) => new Promise(() => { signals.push(init.signal as AbortSignal); })) as unknown as typeof fetch;
  jest.useFakeTimers();
  try {
    const p = send(db, 'model', [text('Huur september')], { target: 'en', now: NOW, fetchImpl: hang });
    await jest.advanceTimersByTimeAsync(29_000);
    expect(signals.map((s) => s.aborted)).toEqual([false]);
    await jest.advanceTimersByTimeAsync(1_000);
    expect([(await p).stop, signals[0].aborted]).toEqual(['silent', true]);
  } finally {
    jest.useRealTimers();
  }
  const p = peers();
  expect((await send(db, 'model', [text('Huur september')], { target: 'en', now: NOW, fetchImpl: p.f })).stop).toBe('silent');
  expect((await send(db, 'classifier', [text('Huur september')], { target: 'en', now: NOW, fetchImpl: p.f })).stop).toBeNull();
  expect(p.calls.model).toEqual([]);
  expect((await send(db, 'model', [text('Huur september')], { target: 'en', now: new Date('2026-10-10T10:01:00Z'), fetchImpl: p.f })).stop).toBeNull();
});
test('F7: another model is asked while the first one is left alone, after the constant', async () => {
  const db = await ready();
  jest.useFakeTimers();
  try {
    const p = send(db, 'model', [text('Huur september')], { target: 'en', now: NOW, fetchImpl: (() => new Promise(() => undefined)) as unknown as typeof fetch });
    await jest.advanceTimersByTimeAsync(30_000);
    expect((await p).stop).toBe('silent');
  } finally {
    jest.useRealTimers();
  }
  const ask = async (model: string) => { await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model }); return (await send(db, 'model', [text('Huur september')], { target: 'en', now: NOW, fetchImpl: peers({ model: (items) => items.map((i) => ({ id: i.id, text: 'Rent September' })) }).f })).stop; };
  expect([await ask('m'), await ask('m2')]).toEqual(['silent', null]);
});
test('F5: a provider that refuses the text gave an answer; one that refuses the key, the money or the model is asked nothing more; the log holds numbers and codes only', async () => {
  const refuse = (status: number) => (async () => ({ ok: false, status, text: async () => 'Content not allowed: Huur september' })) as unknown as typeof fetch;
  const none = { withheld: [], answers: [null] };
  const T: [number, object][] = [
    ...[400, 413, 422].map((n): [number, object] => [n, { ...none, stop: null, failed: 'unreadable' }]),
    ...[401, 402, 403, 404].map((n): [number, object] => [n, { ...none, stop: 'refused' }]),
    ...[429, 500].map((n): [number, object] => [n, { ...none, stop: null, failed: 'no-answer' }]),
  ];
  log.clear();
  for (const [status, said] of T) expect([status, await send(await ready(), 'model', [text('Huur september')], { target: 'en', now: NOW, fetchImpl: refuse(status) })]).toEqual([status, said]);
  expect(JSON.stringify(log.entries())).not.toMatch(/huur|allowed/i);
});
test.each(RECEIVERS)('S-32, to %s: nothing is sent while the list of names cannot be read; the test of the key sends no text and still works', async (to) => {
  const db = await ready();
  const p = peers();
  for (const value of ['["Noor de Wit","Emr', '{"a":"Noor"}', '[1,"Noor"]', '7']) {
    await db.insert(settings).values({ key: 'translate.names', value, updatedAt: 't' }).onConflictDoUpdate({ target: settings.key, set: { value } });
    expect(await sendTo(db, to, [text('Huur september')], p.f)).toEqual({ stop: 'names', withheld: [], answers: [null] });
  }
  expect(p.requests()).toBe(0);
  expect(await testKey(db, { fetchImpl: p.f, now: NOW })).toBe('ok');
  await setSetting(db, 'translate.names', ['Noor de Wit']);
  expect((await sendTo(db, to, [text('Huur september')], p.f)).stop).toBeNull();
});
test('packed: the texts as the requests Google and the model accept', () => {
  const texts = Array.from({ length: 130 }, (_v, i) => text(`Huur ${'september '.repeat(i < 100 ? 1 : 20).trim()}`));
  const parts = packed(texts, 'google');
  expect(parts.flat()).toEqual(texts);
  expect(parts[0]).toHaveLength(100);
  for (const part of parts) expect(part.reduce((n, t) => n + toWire(t.source).length, 0)).toBeLessThanOrEqual(5000);
  const small = packed(texts, 'model');
  expect(small.flat()).toEqual(texts);
  expect(small[0]).toHaveLength(25);
  for (const part of small) expect(part.reduce((n, t) => n + t.source.length + t.machine.length, 0)).toBeLessThanOrEqual(1500);
});
test('S-35, S-62: what the owner’s model refused with is kept as its number, never its words, for that model at that address', async () => {
  const db = await ready();
  const o = (f: typeof fetch) => ({ target: 'en' as const, now: NOW, fetchImpl: f });
  const answer = (status: number) => (async () => ({ ok: false, status, text: async () => 'No such model for: Huur september' })) as unknown as typeof fetch;
  const ask = async (f: typeof fetch) => { await send(db, 'model', [text('Huur september')], o(f)); return modelState(db, NOW); };
  const works = { state: 'works', status: null, silent: false };
  expect(await modelState(db, NOW)).toEqual(works);
  // Too much traffic, a broken server, no network and a text it does not want say nothing about the model.
  for (const f of [answer(429), answer(500), answer(400), (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch]) expect(await ask(f)).toEqual(works);
  expect(await ask(answer(404))).toEqual({ state: 'refused', status: 404, silent: false });
  expect(JSON.stringify(await db.select().from(settings))).not.toMatch(/huur|such model/i);
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm2' });
  expect(await modelState(db, NOW)).toEqual({ state: 'new', status: null, silent: false });
  await setSetting(db, 'ai.default', null);
  expect(await modelState(db, NOW)).toEqual({ state: 'new', status: null, silent: false });
});

import { asc } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { setSetting } from '@/data/repos/settings';
import { setUserTranslation } from '@/data/repos/textTranslations';
import { textTranslations, transactions } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { newCalls, translateFetch, type Fakes } from '@/test-utils/translateFetch';
import { switchOn } from '@/test-utils/translationOn';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async () => undefined }));
import { requestLazy, resetLazy } from '../lazy';
import { readShown, type ReadItem } from '../read';

// What a page asks for: the texts it shows without a translation, once, and only those the step after a sync would offer.
const NOW = new Date('2026-10-10T09:00:00Z');
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
const GYM = 'Maandelijkse bijdrage voor de sportschool';
const english = (h: string) => h.replace(GYM, 'Monthly contribution for the gym').replace('Contributie', 'Contribution');
async function setup(state = 'works') {
  const { db } = makeTestDb();
  mockKeys.clear();
  mockKeys.set('google-translate', 'G-KEY');
  await switchOn(db, 'google');
  await setSetting(db, 'translate.keyState', state);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const descriptionRaw = `SEPA Overboeking · Omschrijving: ${GYM}`;
  const { inserted: [id] } = await insertTransactions(db, [{ accountId, bookingDate: '2025-01-05', amountCents: -1000, currency: 'EUR', counterpartyName: 'Sportclub Zuid B.V.', counterpartyIban: null, descriptionRaw, merchantKey: 'k', displayName: 'n', source: 'camt', dedupeHash: 'h', needsReview: 0, createdAt: 't' }]);
  const calls = newCalls();
  const item: ReadItem = { key: 1, raw: GYM, item: { kind: 'tx_text', raw: GYM, known: ['Sportclub Zuid B.V.'], person: false }, row: { id, descriptionRaw } };
  const ask = (missing: ReadItem[], fakes: Fakes = { google: { translate: english } }, now = NOW) => requestLazy(db, missing, { lang: 'en', now, fetchImpl: translateFetch(fakes, calls) });
  const source = async () => (await db.select({ s: transactions.textSource }).from(transactions).orderBy(asc(transactions.id)))[0].s;
  return { db, calls, item, ask, source };
}
beforeEach(() => resetLazy());

test('a missing text is translated and stored, its bank row remembers where; then it is not missing any more', async () => {
  const { db, calls, item, ask, source } = await setup();
  expect(await ask([item])).toBe(1);
  expect([calls.google.map((c) => c.q), await source()]).toEqual([[[GYM]], GYM]);
  const r = await readShown(db, [item], 'en');
  expect([r.shown[1].text, r.missing]).toEqual(['Monthly contribution for the gym', []]);
});
test('a row whose text was replaced meanwhile remembers nothing', async () => {
  const { item, ask, source } = await setup();
  await ask([{ ...item, row: { ...item.row!, descriptionRaw: 'what it said before' } }]);
  expect(await source()).toBeNull();
});
test.each([['no key', () => { mockKeys.clear(); }, 'works'], ['a key no test worked with', () => undefined, 'new'], ['a refused key', () => undefined, 'refused']])('%s: nobody is asked', async (_name, change, state) => {
  const { calls, item, ask } = await setup(state);
  change();
  expect([await ask([item]), calls.google]).toEqual([0, []]);
});
test('"As received", or a list of names nobody can read: nobody is asked', async () => {
  for (const [key, value] of [['translate.mode', 'original'], ['translate.names', 7]] as const) {
    const { db, calls, item, ask } = await setup();
    await setSetting(db, key, value);
    expect([await ask([item]), calls.google]).toEqual([0, []]);
    resetLazy();
  }
});
test('after a request that failed nobody is asked for five minutes; a change in Settings ends the wait', async () => {
  const { calls, item, ask } = await setup();
  expect(await ask([item], { google: { status: 429 } })).toBe(0);
  expect([await ask([item], undefined, later(4)), calls.google.length]).toEqual([0, 1]);
  resetLazy();
  expect(await ask([item], undefined, later(4))).toBe(1);
  const other = await setup();
  expect(await other.ask([other.item], { google: { status: 503 } }, later(10))).toBe(0);
  expect(await other.ask([other.item], undefined, later(16))).toBe(1);
});
test('a text of which nothing may be sent is looked at once, and its row says so', async () => {
  const { db, calls, item, ask, source } = await setup();
  const raw = 'alimentatie sophie september';
  const person: ReadItem = { ...item, raw, item: { kind: 'tx_text', raw, known: ['Anna Bakker'], person: true } };
  expect([await ask([person]), calls.google, await source()]).toEqual([0, [], '']);
  await db.update(transactions).set({ textSource: null });
  await ask([person]);
  expect(await source()).toBeNull();
});
test('an edit of the owner that comes in while Google is asked stays', async () => {
  const { db, item, ask } = await setup();
  await ask([item], { google: { translate: (h) => { void setUserTranslation(db, { kind: 'tx_text', source: GYM, lang: 'en', text: 'My gym' }, NOW); return english(h); } } });
  expect((await db.select().from(textTranslations)).map((r) => [r.text, r.origin])).toEqual([['My gym', 'user']]);
  expect((await readShown(db, [item], 'en')).shown[1]).toEqual({ text: 'My gym', original: GYM, by: 'owner' });
});
test('one request a time, at most a hundred texts; the rest stays missing', async () => {
  const { calls, ask } = await setup();
  const many = Array.from({ length: 130 }, (_v, i): ReadItem => { const raw = `Contributie sport ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}x`; return { key: i, raw, item: { kind: 'order_line', raw, known: [] } }; });
  expect([await ask(many), calls.google.length]).toEqual([100, 1]);
  expect([await ask(many), calls.google.length]).toEqual([30, 2]);
});

describe('the owner’s own model (S-51, S-52)', () => {
  /** A model with its key, and no word of the owner yet. */
  const own = async () => { const s = await setup(); await setTaskConfig(s.db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' }); mockKeys.set('deepseek', 'M-KEY'); for (const k of ['translate.mode', 'translate.engine', 'translate.consent']) await setSetting(s.db, k, null); return s; };
  const fakes: Fakes = { model: (items) => items.map((i) => ({ id: i.id, text: 'Monthly contribution for the gym' })) };
  test('a page that opens asks nobody before the owner turned the switch on', async () => {
    const { db, calls, item, ask, source } = await own();
    expect([await ask([item], fakes), calls, await source()]).toEqual([0, newCalls(), null]);
    // It does not shut the door either: the page asks as soon as it may.
    await switchOn(db);
    resetLazy();
    expect([await ask([item], fakes), calls.google.length, calls.model.length]).toEqual([1, 0, 1]);
    expect((await readShown(db, [item], 'en')).shown[1]).toEqual({ text: 'Monthly contribution for the gym', original: GYM, by: 'model' });
  });
  test('without Google’s key it works as well', async () => {
    const { db, item, ask } = await own();
    mockKeys.delete('google-translate');
    await switchOn(db);
    expect(await ask([item], fakes)).toBe(1);
  });
});

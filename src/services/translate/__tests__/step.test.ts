import { asc, eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { insertReceipt } from '@/data/repos/receipts';
import { setSetting } from '@/data/repos/settings';
import { translationStore } from '@/data/repos/textTranslations';
import { categories, commitments, llmCalls, products, receiptItems, receipts, subcategories, tasks, textTranslations, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { setTaskConfig } from '@/integrations/model';
import { addChars } from '@/integrations/translate';
import { log } from '@/lib/log';
import { newCalls, translateFetch, type Fakes } from '@/test-utils/translateFetch';
import { switchOn } from '@/test-utils/translationOn';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockKeys.get(id) ?? null,
  setApiKey: async (id: string, key: string | null) => { if (key) mockKeys.set(id, key); else mockKeys.delete(id); },
}));
import { translateIncoming } from '../step';

// The step after a sync: which texts are offered to the flow, and what is remembered about them. What may leave is decided
// by the masking and the gate (integrations/translate). Every name is made up.
const NOW = new Date('2026-10-10T09:00:00Z');
type Db = ReturnType<typeof makeTestDb>['db'];
const DUTCH: [RegExp, string][] = [[/Huur/, 'Rent'], [/huur/, 'rent'], [/september/, 'September'], [/januari/, 'January'], [/oktober/, 'October'], [/Verse volle melk/, 'Fresh whole milk'], [/Zwarte leren jas/, 'Black leather coat'], [/Contributie/, 'Contribution']];
const english = (h: string) => DUTCH.reduce((s, [re, to]) => s.replace(re, to), h);
const better = (items: { id: number; ORIGINAL: string }[]) => items.map((i) => ({ id: i.id, text: `${english(i.ORIGINAL)}.` }));

async function setup(o: { key?: boolean; model?: boolean; on?: 'google' | 'model' | false } = {}) {
  const made = makeTestDb();
  const { db } = made;
  mockKeys.clear();
  if (o.key !== false) { mockKeys.set('google-translate', 'G-KEY'); await setSetting(db, 'translate.keyState', 'works'); }
  if (o.model) { mockKeys.set('deepseek', 'M-KEY'); await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' }); }
  if (o.on !== false) await switchOn(db, o.on ?? 'google');
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  let n = 0;
  const tx = async (text: string, over: Partial<typeof transactions.$inferInsert> = {}) => {
    const { inserted } = await insertTransactions(db, [{
      accountId, bookingDate: '2026-10-05', amountCents: -1000, currency: 'EUR', counterpartyName: 'Verhuurder Zuid B.V.', counterpartyIban: 'NL44RABO0123456789',
      descriptionRaw: `SEPA Overboeking · Omschrijving: ${text}`, merchantKey: 'iban:NL44RABO0123456789', displayName: 'Verhuurder Zuid', source: 'camt', dedupeHash: `h${++n}`, needsReview: 0, createdAt: 't', ...over,
    }]);
    return inserted[0];
  };
  const calls = newCalls();
  const run = (fakes: Fakes = {}, over: Partial<Parameters<typeof translateIncoming>[1]> = {}) =>
    translateIncoming(db, { now: NOW, lang: 'en', fetchImpl: translateFetch({ google: { translate: english }, ...fakes }, calls), ...over });
  const sources = async () => (await db.select({ s: transactions.textSource }).from(transactions).orderBy(asc(transactions.id))).map((r) => r.s);
  const stored = async () => (await db.select().from(textTranslations).orderBy(asc(textTranslations.id))).map((r) => [r.kind, r.source, r.lang, r.text]);
  return { ...made, tx, calls, run, sources, stored, sent: () => [calls.google.length, calls.model.length] };
}

describe('the switch', () => {
  test.each([[true], [false]])('S-52: a sync before the owner turned it on (a key of Google: %s): no request, no row written, one statement', async (key) => {
    const { db, raw, tx, run, sources, stored, sent } = await setup({ key, model: true, on: false });
    await tx('Huur januari');
    await db.insert(tasks).values({ source: 'mail', kind: 'appointment', title: 'Tienminutengesprek', sender: 'school@b.nl', startsAt: '2026-10-25T10:30', confidence: 0.9, createdAt: 't' });
    const spy = jest.spyOn(raw, 'prepare');
    expect(await run()).toEqual({ stored: 0 });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    expect([sent(), await sources(), await stored(), await db.select().from(llmCalls)]).toEqual([[0, 0], [null], [], []]);
  });
  test('turned on, without Google: the owner’s model gets all of it, and a bank row remembers its text', async () => {
    const { db, tx, run, sources, stored, sent } = await setup({ key: false, model: true, on: 'model' });
    await tx('Huur januari');
    await db.insert(tasks).values({ source: 'mail', kind: 'appointment', title: 'Tienminutengesprek', sender: 'school@b.nl', startsAt: '2026-10-25T10:30', confidence: 0.9, createdAt: 't' });
    expect(await run({ model: better })).toEqual({ stored: 2 });
    expect([sent(), await sources()]).toEqual([[0, 1], ['Huur januari']]);
    expect((await stored()).map((r) => r[3]).sort()).toEqual(['Rent January.', 'Tienminutengesprek.']);
  });
  test('M-5: a row whose text an import replaced while the answer was on its way remembers nothing', async () => {
    const { db, tx, run, sources } = await setup();
    const id = await tx('Huur januari');
    await tx('huur oktober');
    await run({ google: { translate: (h) => { (db.update(transactions).set({ descriptionRaw: 'SEPA Overboeking · Omschrijving: Contributie' }).where(eq(transactions.id, id)) as unknown as { run: () => void }).run(); return english(h); } } });
    expect(await sources()).toEqual([null, 'huur oktober']);
  });
  test.each([['a refused key', 'translate.keyState', 'refused'], ['a key no test worked with', 'translate.keyState', 'new'], ['"As received"', 'translate.mode', 'original'], ['a list of names nobody can read', 'translate.names', 7]])('%s: the same, and the rows are looked at again later', async (_name, key, value) => {
    const { db, tx, run, sources, stored, sent } = await setup({ model: true });
    await tx('Huur januari');
    await setSetting(db, key, value);
    expect(await run()).toEqual({ stored: 0 });
    expect([sent(), await sources(), await stored()]).toEqual([[0, 0], [null], []]);
  });
});

describe('bank rows', () => {
  test('the free text goes once, masked; the row remembers under which text its translation stands; a card line has none', async () => {
    const { tx, calls, run, sources, stored } = await setup();
    await tx('Huur januari 12-09-2026');
    await tx('', { descriptionRaw: 'BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31   VEGHEL', merchantKey: 'name:ALBERT HEIJN' });
    await tx('Huur januari 12-10-2026');
    expect(await run()).toEqual({ stored: 1 });
    expect(calls.google.map((c) => [c.q, c.target])).toEqual([[['Huur januari <span translate="no">⟦1⟧</span>'], 'en']]);
    expect([await sources(), await stored()]).toEqual([['Huur januari ⟦1⟧', '', 'Huur januari ⟦1⟧'], [['tx_text', 'Huur januari ⟦1⟧', 'en', 'Rent January ⟦1⟧']]]);
    expect(await run()).toEqual({ stored: 0 });
    expect(calls.google).toHaveLength(1);
  });
  // P-2 and S-20. Only a company shows itself, by its legal form; everybody else may be a person.
  test.each<[who: string, over: Partial<typeof transactions.$inferInsert>]>([
    ['a person', { counterpartyName: 'Kees Voorbeeld' }],
    ['a surname that reads as a legal form', { counterpartyName: 'J. van As' }],
    ['a first name that does', { counterpartyName: 'Ab de Vries' }],
    ['another one', { counterpartyName: 'Maria de Sá' }],
    ['initials that do', { counterpartyName: 'B.V. de Boer' }],
    ['initials behind a title', { counterpartyName: 'Hr B.V. Jansen' }],
    ['a person through a payment service', { counterpartyName: 'Kees Voorbeeld via Tikkie B.V.' }],
    ['a payment request', { counterpartyName: 'Tikkie B.V.', descriptionRaw: 'SEPA Overboeking · Naam: Tikkie B.V. · Omschrijving: Tikkie ID 000412345678, Huur januari, K. Voorbeeld, NL12ABNA0123456789' }],
    ['a person the bank names in the text only', { counterpartyName: null, counterpartyIban: null, merchantKey: 'name:K VOORBEELD', descriptionRaw: 'SEPA Overboeking Naam: K Voorbeeld Omschrijving: Huur januari' }],
    ['nobody knows who', { counterpartyName: null, counterpartyIban: null, merchantKey: 'name:SEPA OVERBOEKING' }],
    ['money of a person that came in', { counterpartyName: 'Kees Voorbeeld', amountCents: 1000 }],
    ['the owner’s other account', { counterpartyName: 'K Voorbeeld', merchantKey: 'transfer:own' }],
    // S-40: who holds the account is not who gets the money.
    ['the person behind an account that collects', { counterpartyName: 'bunq B.V. inz. L. Jansen' }],
    ['the person behind a payment service', { counterpartyName: 'Stichting Mollie Payments inz. Lisa Jansen' }],
    ['somebody a company acts for', { counterpartyName: 'Voorbeeld B.V. namens L. Jansen' }],
    ['a service for private sales', { counterpartyName: 'Online Payment Platform B.V.' }],
    ['the same, as a body', { counterpartyName: 'Stichting Online Betaalplatform' }],
    ['money held for another', { counterpartyName: 'Stichting Derdengelden Buckaroo' }],
    ['family abroad', { counterpartyName: 'Remitly Europe Limited' }],
    ['a payment request that shows in the name only', { counterpartyName: 'Tikkie B.V.' }],
    ['a person, though somebody typed a company in the text', { counterpartyName: 'Kees Voorbeeld', descriptionRaw: '/TRTP/SEPA OVERBOEKING/IBAN/NL44RABO0123456789/NAME/Kees Voorbeeld/REMI/Naam: Stichting De Boog/EREF/NOTPROVIDED' }],
    ['one of two holders whose surname reads as a legal form', { counterpartyName: 'J. Bakker/As' }],
    // The one rule for a company's name (isBusinessName) is stricter since known problems part two, and holds here too.
    ['a person beside the company', { counterpartyName: 'J. Jansen - Bakkerij De Hoek B.V.' }],
    ['a person a body receives for', { counterpartyName: 'Stichting De Hoek t.a.v. L. Jansen' }],
    ['initials behind a comma', { counterpartyName: 'Jansen, B.V.' }],
  ])('not to %s: nothing is sent, and it is not looked at again', async (_who, over) => {
    const { tx, run, sources, stored, sent } = await setup({ model: true });
    await tx('Huur januari', over);
    await run();
    expect([sent(), await sources(), await stored()]).toEqual([[0, 0], [''], []]);
  });
  test.each([
    ['Verhuurder Zuid B.V.'], ['Ziggo Services BV'], ['Stichting Wonen'], ['Vereniging De Hoek'], ['Winkel Noord b.v. via Mollie'], ['Stichting Mollie Payments inz. Winkel Noord B.V.'], ['Klarna Bank AB'],
  ])('to a company: %s', async (counterpartyName) => {
    const { tx, calls, run } = await setup();
    await tx('Huur januari', { counterpartyName });
    await run();
    expect(calls.google.map((c) => c.q)).toEqual([['Huur januari']]);
  });
  test('a fixed cost to a person goes with words of the lists only, and never with who was paid', async () => {
    const { db, tx, calls, run, sources } = await setup();
    await seedTaxonomy(db);
    const [{ id: categoryId }] = await db.select({ id: categories.id }).from(categories).limit(1);
    const [{ id: commitmentId }] = await db.insert(commitments).values({ label: 'Rent', amountCents: 1000, cadence: 'monthly', categoryId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
    const kees = { counterpartyName: 'Kees Bloemen', commitmentId };
    await tx('Huur januari bloemen', kees);
    await tx('huur oktober kelderbox sophie', kees);
    await run();
    expect(calls.google.map((c) => c.q)).toEqual([['Huur januari <span translate="no">⟦1⟧</span>']]);
    expect(await sources()).toEqual(['Huur januari ⟦1⟧', '']);
  });
  // S-39: "is a fixed cost" counts when the owner said so. The detector records and links one by itself.
  test.each<[how: string, detectedJson: string | null, asked: boolean]>([
    ['made by the owner', null, true], ['made of a payment by the owner', '{"seen":1,"sure":false,"manual":true}', true], ['found, then edited by the owner', '{"seen":3,"sure":true,"edited":true}', true],
    ['found by the detector', '{"seen":3,"sure":true,"confidence":0.95,"role":"other"}', false], ['found, and taken together with another', '{"seen":3,"joined":"2026-10-01"}', false],
  ])('a fixed cost to a person %s', async (_how, detectedJson, asked) => {
    const { db, tx, run, sources, sent } = await setup({ model: true });
    await seedTaxonomy(db);
    const [{ id: categoryId }] = await db.select({ id: categories.id }).from(categories).limit(1);
    const [{ id: commitmentId }] = await db.insert(commitments).values({ label: 'Lisa Jansen', amountCents: 1000, cadence: 'monthly', categoryId, confirmed: 1, active: 1, detectedJson }).returning({ id: commitments.id });
    await tx('Huur januari', { counterpartyName: 'Lisa Jansen', commitmentId });
    await tx('huur oktober', { commitmentId }); // to a company it does not matter who found it
    await run();
    expect([sent()[0], await sources()]).toEqual([1, [asked ? 'Huur januari' : '', 'huur oktober']]);
  });
  test('who was paid is held back in a company’s text too', async () => {
    const { tx, calls, run } = await setup();
    await tx('Huur januari Jansen', { counterpartyName: 'Huur Jansen B.V.' });
    await run();
    expect(calls.google[0].q).toEqual(['<span translate="no">⟦1⟧</span> januari <span translate="no">⟦2⟧</span>']);
  });
  test('35 days back, the newest first; a row that has no payee yet waits for the next run', async () => {
    const { tx, calls, run, sources } = await setup();
    await tx('huur oktober', { bookingDate: '2026-09-05' });
    await tx('Contributie', { bookingDate: '2026-09-04' }); // the 36th day
    await tx('Huur januari', { bookingDate: '2026-10-09' });
    await tx('Huur', { merchantKey: '' });
    await run();
    expect(calls.google[0].q).toEqual(['Huur januari', 'huur oktober']);
    expect(await sources()).toEqual(['huur oktober', null, 'Huur januari', null]);
  });
  test('a request that fails leaves its rows for the next run; what was decided without one stays decided', async () => {
    const { tx, run, sources, stored } = await setup();
    await tx('Huur januari');
    await tx('Huur januari', { counterpartyName: 'Kees Voorbeeld' });
    expect(await run({ google: { status: 429 } })).toEqual({ stored: 0 });
    expect([await sources(), await stored()]).toEqual([[null, ''], []]);
    expect(await run()).toEqual({ stored: 1 });
    expect(await sources()).toEqual(['Huur januari', '']);
  });
  test('S-36: what the model left at Google’s monthly stop stays open, and Google gets it in the next month', async () => {
    const { db, tx, calls, run, sources } = await setup({ model: true });
    await tx('Huur januari');
    await addChars(db, NOW, 449_999);
    await run({ model: () => 'garbage' });
    expect([await sources(), calls.google]).toEqual([[null], []]);
    const asked = calls.model.length;
    await run({ model: () => 'garbage' });
    expect(calls.model).toHaveLength(asked);
    await run({ model: better }, { now: new Date('2026-11-02T09:00:00Z') });
    expect([await sources(), calls.google.map((c) => c.q)]).toEqual([['Huur januari'], [['Huur januari']]]);
  });
});

describe('order and receipt lines', () => {
  const line = (name: string, lineTotalCents = 250) => ({ name, qty: 1, unitPriceCents: 250, lineTotalCents, discountCents: 0 });
  const receipt = (db: Db, externalId: string, source: string, purchasedAt: string, names: ReturnType<typeof line>[]) =>
    insertReceipt(db, { source, externalId, merchant: 'Dorpswinkel', store: null, purchasedAt, totalCents: 500, imagePath: null, rawJson: null, rawSource: null, checkNote: null }, names);
  test('what is new goes: from the shop, from a mail, without the price; not a discount, a line with a product, an old or an edited receipt', async () => {
    const { db, calls, run, stored } = await setup();
    await seedTaxonomy(db);
    const [{ id: subcategoryId }] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
    const [{ id: productId }] = await db.insert(products).values({ canonicalName: 'Kaas', subcategoryId, unit: 'pc', createdAt: 't' }).returning({ id: products.id });
    const { itemIds } = await receipt(db, 'r1', 'ah', '2026-10-01', [line('Verse volle melk 2,49'), line('Kaas belegen'), line('Verse volle melk korting', -50)]);
    await db.update(receiptItems).set({ productId }).where(eq(receiptItems.id, itemIds[1]));
    await receipt(db, 'm1', 'mail', '2026-10-02', [line('Zwarte leren jas')]);
    await receipt(db, 'r2', 'ah', '2026-08-01', [line('Verse volle yoghurt')]);
    const edited = await receipt(db, 'r3', 'photo', '2026-10-03', [line('Verse sla')]);
    await db.update(receipts).set({ ownerEditedAt: 't' }).where(eq(receipts.id, edited.id));
    const typed = await receipt(db, 'r4', 'photo', '2026-10-04', [line('Verse prei'), line('Verse bieslook')]); // a line typed before edits were marked on the receipt
    await db.update(receiptItems).set({ kindSource: 'manual' }).where(eq(receiptItems.id, typed.itemIds[0]));
    expect(await run()).toEqual({ stored: 2 });
    expect(calls.google.map((c) => c.q)).toEqual([['Zwarte leren jas', 'Verse volle melk <span translate="no">⟦1⟧</span>']]);
    expect((await stored()).map(([kind, source]) => [kind, source])).toEqual([['order_line', 'Zwarte leren jas'], ['receipt_line', 'Verse volle melk ⟦1⟧']]);
    expect(await run()).toEqual({ stored: 0 });
    expect(calls.google).toHaveLength(1);
  });
  test('in the Dutch app only the lines of a mail go, and the bank rows wait for another language', async () => {
    const { db, tx, calls, run, sources } = await setup();
    await tx('Huur januari');
    await receipt(db, 'r1', 'ah', '2026-10-01', [line('Verse volle melk')]);
    await receipt(db, 'm1', 'mail', '2026-10-02', [line('Black coat')]);
    await run({ google: { translate: () => 'Zwarte jas', detect: () => 'en' } }, { lang: 'nl' });
    expect(calls.google.map((c) => [c.q, c.target])).toEqual([[['Black coat'], 'nl']]);
    expect(await sources()).toEqual([null]);
    await run();
    expect(await sources()).toEqual(['Huur januari']);
  });
});

describe('the agenda', () => {
  const item = { sender: 'a@b.nl', confidence: 1, createdAt: 't', source: 'mail', kind: 'appointment' } as const;
  test('title and summary of an open item from mail go to the owner’s model and to nobody else', async () => {
    const { db, calls, run, stored } = await setup({ model: true });
    await db.insert(tasks).values([
      { ...item, title: 'Gesprek met juf Marieke', summary: 'Controle om 10:30' },
      { ...item, title: 'Afspraak school', status: 'done' }, { ...item, title: 'Afspraak kapper', ownerEdited: 1 }, { ...item, title: '', summary: 'Weg' },
      { ...item, source: 'manual', kind: 'action', title: 'Melk kopen' },
    ]);
    expect(await run({ model: better })).toEqual({ stored: 2 });
    expect([calls.google, calls.model.map((c) => c.ITEMS.map((i: { ORIGINAL: string }) => i.ORIGINAL))]).toEqual([[], [['Gesprek met juf ⟦1⟧', 'Controle om ⟦1⟧']]]);
    expect((await stored()).map(([kind]) => kind)).toEqual(['agenda_text', 'agenda_text']);
    expect(await run({ model: better })).toEqual({ stored: 0 });
    expect(calls.model).toHaveLength(1);
  });
  test('without a model nothing is done; with one, also when Google has stopped or refuses', async () => {
    const { db, tx, calls, run } = await setup();
    await db.insert(tasks).values({ ...item, title: 'Tandarts controle' });
    await run();
    expect(calls.model).toEqual([]);
    mockKeys.set('deepseek', 'M-KEY');
    await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
    await tx('Huur januari');
    await run({ google: { status: 400 }, model: better });
    expect(calls.model.map((c) => c.ITEMS[0].KIND)).toEqual(['agenda_text']);
  });
  test('no request to the model when Google could not be reached: the phone is offline', async () => {
    const { db, tx, calls, run } = await setup({ model: true });
    await db.insert(tasks).values({ ...item, title: 'Tandarts controle' });
    await tx('Huur januari');
    await run({ google: { status: 503 }, model: better });
    expect(calls.model).toEqual([]);
  });
});

describe('one run', () => {
  test('repolishFlagged once, after the new texts: what is still doubted is improved, and that counts as stored', async () => {
    const { db, calls, run, stored } = await setup({ model: true });
    await translationStore(db).add([{ kind: 'order_line', source: 'Zwarte jas', sourceLang: 'nl', lang: 'en', text: 'Black coat', origin: 'machine', checked: 'flagged', leftBy: null }], NOW);
    expect(await run({ model: (items) => items.map((i) => ({ id: i.id, text: 'Black jacket' })) })).toEqual({ stored: 1 });
    expect([calls.model.length, await stored()]).toEqual([1, [['order_line', 'Zwarte jas', 'en', 'Black jacket']]]);
    await run({ model: better });
    expect(calls.model).toHaveLength(1);
  });
  test('three requests to Google in all; the next run goes on', async () => {
    const { db, calls, run, sources, stored } = await setup();
    const letters = (n: number) => String.fromCharCode(97 + Math.floor(n / 26), 97 + (n % 26));
    await insertReceipt(db, { source: 'ah', externalId: 'r1', merchant: 'Dorpswinkel', store: null, purchasedAt: '2026-10-01', totalCents: 1, imagePath: null, rawJson: null, rawSource: null, checkNote: null },
      Array.from({ length: 450 }, (_v, i) => ({ name: `Verse volle melk maat q${letters(i)}`, qty: 1, unitPriceCents: 1, lineTotalCents: 1, discountCents: 0 })));
    await run();
    expect(calls.google.map((c) => c.q.length)).toEqual([100, 100, 100]);
    await run();
    expect([calls.google.length, (await stored()).length, await sources()]).toEqual([5, 450, []]);
  });
  test('the language is the caller’s', async () => {
    const { tx, calls, run, stored } = await setup();
    await tx('Huur januari');
    await run({ google: { translate: () => 'إيجار يناير' } }, { lang: 'ar' });
    expect([calls.google[0].target, await stored()]).toEqual(['ar', [['tx_text', 'Huur januari', 'ar', 'إيجار يناير']]]);
  });
  test('no text and no name in the log', async () => {
    const { tx, run } = await setup({ model: true });
    await tx('Huur januari kelderbox', { counterpartyName: 'Jansen Verhuur B.V.' });
    log.clear();
    await run({ google: { status: 400 }, model: () => 'garbage' });
    expect(JSON.stringify(log.entries())).not.toMatch(/huur|kelderbox|jansen/i);
  });
});

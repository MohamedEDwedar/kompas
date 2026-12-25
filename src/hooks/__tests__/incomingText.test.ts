import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { insertReceipt } from '@/data/repos/receipts';
import { setSetting } from '@/data/repos/settings';
import { translationStore } from '@/data/repos/textTranslations';
import { categories, commitments, receiptItems, receipts } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { loadReceiptDetail } from '../useReceipt';
import { loadTransactionDetail } from '../useTransaction';

// What the transaction and the receipt page get of a received text: it shows, and what of it may be asked for. The rule for the
// asking is the step's own (services/translate/bankText.ts, lineText.ts). Every name is made up.
const NOW = new Date('2026-10-10T09:00:00Z');
const GYM = 'Maandelijkse bijdrage voor de sportschool';
async function world() {
  const { raw, db } = makeTestDb();
  await setSetting(db, 'translate.mode', 'mine'); // the owner turned it on
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  let n = 0;
  const tx = async (over: Partial<Parameters<typeof insertTransactions>[1][number]> = {}) => (await insertTransactions(db, [{
    accountId, bookingDate: '2025-01-05', amountCents: -1000, currency: 'EUR', counterpartyName: 'Sportclub Zuid B.V.', counterpartyIban: 'NL44RABO0123456789',
    descriptionRaw: `SEPA Overboeking · Omschrijving: ${GYM}`, merchantKey: 'iban:NL44RABO0123456789', displayName: 'n', source: 'camt', dedupeHash: `h${++n}`, needsReview: 0, createdAt: 't', ...over,
  }])).inserted[0];
  const count = async (job: () => Promise<unknown>) => { const spy = jest.spyOn(raw, 'prepare'); await job(); const c = spy.mock.calls.length; spy.mockRestore(); return c; };
  return { db, tx, count };
}

describe('the transaction page', () => {
  test('the free part of the bank’s line, however old: translated with what was received, or named as missing with its row', async () => {
    const { db, tx } = await world();
    const id = await tx();
    const before = (await loadTransactionDetail(db, id, NOW, 'en'))!;
    expect(before.description).toEqual({ text: GYM, original: null, by: null });
    expect(before.missing).toEqual([{ key: id, raw: GYM, item: { kind: 'tx_text', raw: GYM, known: ['Sportclub Zuid B.V.', 'Sportclub Zuid B.V.'], person: false }, row: { id, descriptionRaw: `SEPA Overboeking · Omschrijving: ${GYM}` } }]);
    await translationStore(db).add([{ kind: 'tx_text', source: GYM, sourceLang: 'nl', lang: 'en', text: 'Monthly contribution for the gym', origin: 'machine', checked: 'ok', leftBy: null }], NOW);
    const after = (await loadTransactionDetail(db, id, NOW, 'en'))!;
    expect([after.description, after.missing, after.descriptionRaw]).toEqual([{ text: 'Monthly contribution for the gym', original: GYM, by: 'google' }, [], `SEPA Overboeking · Omschrijving: ${GYM}`]);
  });
  test('what the step would not offer is shown as received and never named as missing', async () => {
    const { db, tx } = await world();
    await seedTaxonomy(db);
    const [{ id: categoryId }] = await db.select({ id: categories.id }).from(categories).limit(1);
    const cost = async (detectedJson: string | null) => (await db.insert(commitments).values({ label: 'Gym', amountCents: 1000, cadence: 'monthly', categoryId, confirmed: 1, active: 1, detectedJson }).returning({ id: commitments.id }))[0].id;
    const person = { counterpartyName: 'Lisa Jansen' };
    const T: [what: string, over: Parameters<typeof tx>[0], missing: number][] = [
      ['a person', person, 0], ['a cost to a person that the detector found', { ...person, commitmentId: await cost('{"seen":3}') }, 0], ['one the owner made', { ...person, commitmentId: await cost(null) }, 1],
      ['a row nobody read yet', { merchantKey: '' }, 0], ['a request for money', { counterpartyName: 'Tikkie B.V.' }, 0], ['a company', {}, 1],
    ];
    for (const [what, over, missing] of T) {
      const m = (await loadTransactionDetail(db, await tx(over), NOW, 'en'))!;
      expect([what, m.description, m.missing!.length]).toEqual([what, { text: GYM, original: null, by: null }, missing]);
    }
  });
  test('a card payment has no such part, and costs no statement more', async () => {
    const { db, tx, count } = await world();
    const card = await tx({ descriptionRaw: 'BEA, Betaalpas   DORPSWINKEL 12 DORPSTAD,PAS001   NR:AAAA11, 01.01.26/10:00   DORPSTAD' });
    const m = (await loadTransactionDetail(db, card, NOW, 'en'))!;
    expect([m.description, m.missing]).toEqual([null, undefined]);
    const plain = await count(() => loadTransactionDetail(db, card, NOW, 'en'));
    const id = await tx();
    expect(await count(() => loadTransactionDetail(db, id, NOW, 'en'))).toBe(plain + 2); // the setting with the names, and the translations
  });
});

describe('the receipt page', () => {
  const line = (name: string, lineTotalCents = 250) => ({ name, qty: 1, unitPriceCents: 250, lineTotalCents, discountCents: 0 });
  const receipt = (db: Awaited<ReturnType<typeof world>>['db'], source: string, names: ReturnType<typeof line>[]) =>
    insertReceipt(db, { source, externalId: `r${source}`, merchant: 'Dorpswinkel', store: null, purchasedAt: '2025-01-05', totalCents: 500, imagePath: null, rawJson: null, rawSource: null, checkNote: null }, names);
  test('the lines without a product’s name, not a discount; as an order’s or a shop’s', async () => {
    const { db } = await world();
    const { id, itemIds } = await receipt(db, 'mail', [line('Zwarte leren jas'), line('Korting', -50), line('Boodschappen')]);
    const r = (await loadReceiptDetail(db, id, 'en'))!;
    expect(r.shown).toEqual({ [itemIds[0]]: { text: 'Zwarte leren jas', original: null, by: null }, [itemIds[2]]: { text: 'Groceries', original: 'Boodschappen', by: null } });
    expect(r.missing!.map((m) => [m.key, m.item])).toEqual([[itemIds[0], { kind: 'order_line', raw: 'Zwarte leren jas', known: [] }]]);
    const shop = await receipt(db, 'ah', [line('Zwarte leren jas')]);
    expect((await loadReceiptDetail(db, shop.id, 'en'))!.missing!.map((m) => m.item!.kind)).toEqual(['receipt_line']);
    expect((await loadReceiptDetail(db, shop.id, 'nl'))!.missing).toEqual([]);
  });
  test('a receipt the owner changed, or of which a line was typed before that was marked: nothing is asked', async () => {
    const { db } = await world();
    const a = await receipt(db, 'ah', [line('Zwarte leren jas')]);
    await db.update(receipts).set({ ownerEditedAt: 't' }).where(eq(receipts.id, a.id));
    const b = await receipt(db, 'lidl', [line('Zwarte leren jas'), line('Cadeau voor Lisa')]);
    await db.update(receiptItems).set({ kindSource: 'manual' }).where(eq(receiptItems.id, b.itemIds[1]));
    for (const { id } of [a, b]) expect((await loadReceiptDetail(db, id, 'en'))!.missing).toEqual([]);
  });
  test('with the switch off nothing is missing, and the line reads as it did before there was one: from the word list', async () => {
    const { db } = await world();
    const { id, itemIds } = await receipt(db, 'mail', [line('Zwarte leren jas'), line('Boodschappen')]);
    await setSetting(db, 'translate.mode', null);
    expect(await loadReceiptDetail(db, id, 'en')).toMatchObject({ missing: [], shown: { [itemIds[0]]: { text: 'Zwarte leren jas', original: null }, [itemIds[1]]: { text: 'Groceries', original: 'Boodschappen' } } });
  });
  test('an unknown receipt', async () => { expect(await loadReceiptDetail((await world()).db, 99, 'en')).toBeNull(); });
});

describe('the demo (S-45)', () => {
  test('its three texts are stored translations of the owner’s model, the way it is without Google; in Dutch they show once', async () => {
    const { db } = makeTestDb();
    await seedDemo(db, null);
    const rent = async (lang: 'en' | 'nl' | 'ar') => (await loadTransactionDetail(db, 'demo-tx-2', NOW, lang))!.description;
    const order = async (lang: 'en' | 'nl' | 'ar') => Object.values((await loadReceiptDetail(db, 6, lang))!.shown!);
    expect([await rent('en'), await rent('ar'), await rent('nl')]).toEqual([
      { text: 'Rent September', original: 'Huur september', by: 'model' }, { text: 'إيجار سبتمبر', original: 'Huur september', by: 'model' }, { text: 'Huur september', original: null, by: null },
    ]);
    expect(await order('en')).toEqual([{ text: 'Desk lamp', original: 'Bureaulamp', by: 'model' }, { text: 'Batteries AA 8-pack', original: 'Batterijen AA 8 stuks', by: 'model' }]);
    expect((await order('ar')).map((s) => [s.original, s.by])).toEqual([['Bureaulamp', 'model'], ['Batterijen AA 8 stuks', 'model']]);
    expect((await order('nl')).map((s) => [s.text, s.original])).toEqual([['Bureaulamp', null], ['Batterijen AA 8 stuks', null]]);
  });
});

import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { listLiabilities } from '@/data/repos/liabilities';
import { answerPayLater, changeCategory } from '@/data/repos/rules';
import { alerts, categories, liabilities, liabilityPayments, merchantRules, transactions } from '@/data/schema';
import { postProcessNew } from '@/services/sync/postProcess';
import { getSetting } from '@/data/repos/settings';
import { categoriseMerchants } from '@/integrations/llm/tasks/categorise';
import { setTaskConfig } from '@/integrations/llm/settings';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import type { Db } from '@/data/db';

// Task 4b pay-later fix (Jev audit, 27 Sep): Klarna and Riverty direct debits carry an `iban:` key that no seed
// rule reaches, and the model prompt filed them under `lening`, so bank-side debt detection never fired. Jev now
// asks per new debit merchant whether it is a pay-later or credit provider, and which one.
const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null }));
beforeEach(() => { mockKeys.clear(); mockKeys.set('typesafe', 'ts-key'); });

const KLARNA_IBAN = 'NL12DEUT0265186420';
const row = (acc: number, hash: string, date: string, extra: { descriptionRaw: string; counterpartyIban?: string; counterpartyName?: string }) => ({ accountId: acc, bookingDate: date, amountCents: -4995, currency: 'EUR', merchantKey: '', source: 'camt' as const, dedupeHash: hash, needsReview: 0, createdAt: 't', ...extra });
const ibanDebit = (acc: number, hash: string, date: string) => row(acc, hash, date, { descriptionRaw: `SEPA Incasso algemeen doorlopend Incassant: DE12ZZZ00000012345 Naam: Klarna Bank AB IBAN: ${KLARNA_IBAN} Omschrijving: Termijn 2 van 3 Naam: J. de Vries`, counterpartyIban: KLARNA_IBAN, counterpartyName: 'Klarna Bank AB' });
const nameDebit = (acc: number, hash: string, date: string) => row(acc, hash, date, { descriptionRaw: 'SEPA Incasso algemeen doorlopend Naam: KLARNA BANK AB Omschrijving: Klarna betaling 88213' });

// Jev says pay-later with `yes`, provider Klarna; the category Choice (a name only) says lening, as the old prompt did.
const payLater = (yes: number): Pick => (id) => {
  if (id.endsWith('_credit')) return { yes: yes };
  if (id.endsWith('_provider')) return { choice: 'klarna', confidence: 0.93 };
  return { choice: 'lening', confidence: 0.7 };
};

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  return { db, acc };
}
const NOW = new Date('2026-09-27T10:00:00.000Z');
const openstaand = async (db: Db) => (await db.select().from(categories).where(eq(categories.key, 'openstaand')))[0].id;

test('an iban: Klarna direct debit at 0.90 → openstaand as "Klarna", and its liability follows the debits', async () => {
  const { db, acc } = await setup();
  const sent: any[] = [];
  const f = classifierFetch(payLater(0.9), sent);
  const { inserted } = await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')]);
  const r = await postProcessNew(db, inserted, { fetchImpl: f });
  const [tx] = await db.select().from(transactions);
  expect([tx.merchantKey, tx.categoryId, tx.needsReview, tx.displayName]).toEqual([`iban:${KLARNA_IBAN}`, await openstaand(db), 0, 'Klarna']);
  expect((await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, `iban:${KLARNA_IBAN}`)))[0]).toMatchObject({ displayName: 'Klarna', source: 'llm', promptVersion: 'paylater.jev@v3', confidence: 0.9 });
  expect(r.liabilities).toEqual({ created: 1, payments: 1 });

  // The pay-later request for an iban: key: the counterparty name only when it is clearly a business ("AB"), the
  // PII-stripped descriptions with the creditor id, amounts and dates — never an IBAN or a person's name.
  const credit = sent.find((b) => 'm0_credit' in b.questions);
  expect(credit.state.m0).toEqual({ payee: 'Klarna Bank AB', descriptions: [expect.stringContaining('Omschrijving: Termijn')], payments: [{ date: '2026-08-01', amount: -49.95 }] });
  expect(credit.state.m0.descriptions[0]).toContain('Incassant: DE12ZZZ00000012345');
  expect(JSON.stringify(credit)).not.toMatch(/NL12DEUT|NL00ABNA|de Vries/);
  // The category request names it too.
  expect(sent.find((b) => 'm0' in b.questions).state.m0).toBe('Klarna Bank AB');

  // The next debit reaches the rule directly (no Jev call) and pays the same liability.
  const calls = sent.length;
  const { inserted: next } = await insertTransactions(db, [ibanDebit(acc, 'k2', '2026-09-01')]);
  expect((await postProcessNew(db, next, { fetchImpl: f })).liabilities).toEqual({ created: 0, payments: 1 });
  expect(sent).toHaveLength(calls);
  expect((await listLiabilities(db)).map((l) => [l.label, l.provider, l.needsBalance])).toEqual([['Klarna', 'klarna', true]]);
  // The balance is never written by AI: it stays for the owner (0 until entered).
  expect((await db.select().from(liabilities))[0].currentBalanceCents).toBe(0);
});

// Task 8b: a guess in the check band (0.50–0.80) asks the owner in the Inbox: "Is <payee> a pay-later provider?".
// Until the answer the rows keep the category answer (here lening, 0.70, so they show the review chip too).
const lening = async (db: Db) => (await db.select().from(categories).where(eq(categories.key, 'lening')))[0].id;
const questions = async (db: Db) => (await db.select().from(alerts)).filter((a) => a.kind === 'paylater_question');

test('at 0.60 → the category answer with review, one Inbox question, and no liability until the owner answers', async () => {
  const { db, acc } = await setup();
  const f = classifierFetch(payLater(0.6), []);
  const { inserted } = await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')]);
  expect((await postProcessNew(db, inserted, { fetchImpl: f })).liabilities).toEqual({ created: 0, payments: 0 });
  const [tx] = await db.select().from(transactions);
  expect([tx.categoryId, tx.needsReview]).toEqual([await lening(db), 1]);
  const [q, ...more] = await questions(db);
  expect(more).toEqual([]);
  expect(q).toMatchObject({ dedupeKey: `paylater_question:iban:${KLARNA_IBAN}`, severity: 'info', scheduledFor: null, acknowledgedAt: null });
  expect(JSON.parse(q.payloadJson)).toEqual({ merchantKey: `iban:${KLARNA_IBAN}`, payee: 'Klarna Bank AB', label: 'Klarna', route: null });
  // A second debit (and a second run over the same key) asks nothing new.
  const { inserted: next } = await insertTransactions(db, [ibanDebit(acc, 'k2', '2026-09-01')]);
  expect((await postProcessNew(db, next, { fetchImpl: f })).liabilities).toEqual({ created: 0, payments: 0 });
  await categoriseMerchants(db, [`iban:${KLARNA_IBAN}`], { fetchImpl: f });
  expect(await questions(db)).toHaveLength(1);
  expect(await db.select().from(liabilities)).toEqual([]);
  expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['paylater_question']);
});

test('Yes: the merchant rule becomes a manual openstaand rule, every row moves, and the liability asks for its balance', async () => {
  const { db, acc } = await setup();
  const f = classifierFetch(payLater(0.6), []);
  await postProcessNew(db, (await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')])).inserted, { fetchImpl: f });
  await postProcessNew(db, (await insertTransactions(db, [ibanDebit(acc, 'k2', '2026-09-01')])).inserted, { fetchImpl: f });
  const [q] = await questions(db);
  await answerPayLater(db, q.id, true, NOW);
  expect((await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, `iban:${KLARNA_IBAN}`)))[0]).toMatchObject({ categoryId: await openstaand(db), source: 'manual', displayName: 'Klarna' });
  expect((await db.select().from(transactions)).map((t) => [t.categoryId, t.needsReview])).toEqual([[await openstaand(db), 0], [await openstaand(db), 0]]);
  expect((await listLiabilities(db)).map((l) => [l.label, l.provider, l.needsBalance])).toEqual([['Klarna', 'klarna', true]]);
  expect(await db.select().from(liabilityPayments)).toHaveLength(2);
  const all = await db.select().from(alerts);
  expect(all.map((a) => [a.kind, a.acknowledgedAt != null])).toEqual([['paylater_question', true], ['liability_needs_balance', false]]);
  expect(await getSetting(db, `paylater.answer:iban:${KLARNA_IBAN}`)).toBe('yes');
  // The next debit pays the same liability, without a Jev call.
  const sent: any[] = [];
  const r = await postProcessNew(db, (await insertTransactions(db, [ibanDebit(acc, 'k3', '2026-10-01')])).inserted, { fetchImpl: classifierFetch(payLater(0.6), sent) });
  expect(r.liabilities).toEqual({ created: 0, payments: 1 });
  // No categorise or pay-later call; the third instalment makes a recurring candidate, which H1 asks about (`r<n>`).
  expect(sent.filter((b) => !Object.keys(b.questions).every((id) => /^r\d+(_contract)?$/.test(id)))).toEqual([]);
});

test('No: the rows keep their category and stop asking, and the key is never asked (nor made openstaand) again', async () => {
  const { db, acc } = await setup();
  const f = classifierFetch(payLater(0.6), []);
  await postProcessNew(db, (await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')])).inserted, { fetchImpl: f });
  const [q] = await questions(db);
  await answerPayLater(db, q.id, false, NOW);
  expect((await db.select().from(transactions)).map((t) => [t.categoryId, t.needsReview])).toEqual([[await lening(db), 0]]);
  expect((await questions(db)).map((a) => a.acknowledgedAt != null)).toEqual([true]);
  expect(await getSetting(db, `paylater.answer:iban:${KLARNA_IBAN}`)).toBe('no');
  // Asked again (even sure this time, even after the old question is gone): no question, no openstaand, no liability.
  await db.delete(alerts);
  await categoriseMerchants(db, [`iban:${KLARNA_IBAN}`], { fetchImpl: classifierFetch(payLater(0.6), []) });
  await categoriseMerchants(db, [`iban:${KLARNA_IBAN}`], { fetchImpl: classifierFetch(payLater(0.95), []) });
  expect(await questions(db)).toEqual([]);
  expect((await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, `iban:${KLARNA_IBAN}`)))[0].categoryId).toBe(await lening(db));
  await postProcessNew(db, (await insertTransactions(db, [ibanDebit(acc, 'k2', '2026-09-01')])).inserted, { fetchImpl: f });
  expect(await db.select().from(liabilities)).toEqual([]);
});

test('an answered question does nothing a second time; a question id that is not a pay-later question is ignored', async () => {
  const { db, acc } = await setup();
  await postProcessNew(db, (await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')])).inserted, { fetchImpl: classifierFetch(payLater(0.6), []) });
  const [q] = await questions(db);
  await answerPayLater(db, q.id, false, NOW);
  await answerPayLater(db, q.id, true, NOW);
  expect(await getSetting(db, `paylater.answer:iban:${KLARNA_IBAN}`)).toBe('no');
  expect(await db.select().from(liabilities)).toEqual([]);
  await expect(answerPayLater(db, 999, true, NOW)).resolves.toBeUndefined();
});

test('the owner still confirms by picking Openstaand by hand: the liability follows and the question is closed', async () => {
  const { db, acc } = await setup();
  const f = classifierFetch(payLater(0.6), []);
  await postProcessNew(db, (await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')])).inserted, { fetchImpl: f });
  const { inserted: next } = await insertTransactions(db, [ibanDebit(acc, 'k2', '2026-09-01')]);
  await postProcessNew(db, next, { fetchImpl: f });
  await changeCategory(db, { txId: next[0], categoryId: await openstaand(db), applyToEarlier: true });
  expect((await listLiabilities(db)).map((l) => [l.label, l.provider, l.needsBalance])).toEqual([['Klarna', 'klarna', true]]);
  expect(await db.select().from(liabilityPayments)).toHaveLength(2);
  expect((await questions(db)).map((a) => a.acknowledgedAt != null)).toEqual([true]);
  expect((await db.select().from(transactions)).map((t) => t.needsReview)).toEqual([0, 0]);
});

test('below 0.50 nothing changes: the category answer decides', async () => {
  const { db, acc } = await setup();
  const { inserted } = await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')]);
  const r = await postProcessNew(db, inserted, { fetchImpl: classifierFetch(payLater(0.3), []) });
  expect(r.liabilities).toEqual({ created: 0, payments: 0 });
  const lening = (await db.select().from(categories).where(eq(categories.key, 'lening')))[0].id;
  expect((await db.select().from(transactions))[0]).toMatchObject({ categoryId: lening, needsReview: 1 });
});

test('"KLARNA BANK AB" (a name: variant no seed rule matches) is detected the same way', async () => {
  const { db, acc } = await setup();
  const { inserted } = await insertTransactions(db, [nameDebit(acc, 'n1', '2026-08-01')]);
  const r = await postProcessNew(db, inserted, { fetchImpl: classifierFetch(payLater(0.9), []) });
  const [tx] = await db.select().from(transactions);
  expect([tx.merchantKey, tx.categoryId, tx.displayName]).toEqual(['name:KLARNA BANK AB', await openstaand(db), 'Klarna']);
  expect(r.liabilities).toEqual({ created: 1, payments: 1 });
  expect((await listLiabilities(db)).map((l) => [l.label, l.provider])).toEqual([['Klarna', 'klarna']]);
});

// Review fix: without a TypeSafe key the model prompt (categorise@v3) offers Openstaand and routes Klarna, Riverty,
// in3, AfterPay and Billink there instead of "Loan repayment", so the same liability flow runs.
test('no Jev key, a model set up: a Klarna IBAN direct debit is categorised openstaand and the liability follows', async () => {
  mockKeys.clear();
  mockKeys.set('deepseek', 'sk');
  const { db, acc } = await setup();
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const bodies: any[] = [];
  const model = (body: any) => { bodies.push(body); return [{ merchant_key: 'ref:1', display_name: 'Klarna', category: 'Buy-now-pay-later', subcategory: null, confidence: 0.95 }]; };
  const { inserted } = await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')]);
  const r = await postProcessNew(db, inserted, { fetchImpl: classifierFetch(() => undefined, [], model) });
  const prompt = JSON.stringify(bodies[0].messages);
  expect(prompt).toContain('Buy-now-pay-later');
  expect(prompt).toMatch(/Klarna, Riverty, in3, AfterPay, Billink[^"]*→ \\"Buy-now-pay-later\\"/);
  expect(prompt).not.toMatch(/NL12DEUT/);
  const [tx] = await db.select().from(transactions);
  expect([tx.categoryId, tx.displayName, tx.promptVersion]).toEqual([await openstaand(db), 'Klarna', 'categorise@v3']);
  expect(r.liabilities).toEqual({ created: 1, payments: 1 });
  expect((await listLiabilities(db)).map((l) => [l.label, l.provider])).toEqual([['Klarna', 'klarna']]);
});

// Task 8b: the model's own pay-later guess below the act band asks the same question; the rows wait uncategorised.
test('no Jev key: the model\'s Buy-now-pay-later at 0.75 asks the question instead of filing the rows', async () => {
  mockKeys.clear();
  mockKeys.set('deepseek', 'sk');
  const { db, acc } = await setup();
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const model = () => [{ merchant_key: 'ref:1', display_name: 'Klarna', category: 'Buy-now-pay-later', subcategory: null, confidence: 0.75 }];
  const f = classifierFetch(() => undefined, [], model);
  const r = await postProcessNew(db, (await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')])).inserted, { fetchImpl: f });
  expect(r.liabilities).toEqual({ created: 0, payments: 0 });
  expect((await db.select().from(transactions)).map((t) => [t.categoryId, t.needsReview])).toEqual([[null, 1]]);
  const [q, ...more] = await questions(db);
  expect(more).toEqual([]);
  expect(JSON.parse(q.payloadJson)).toEqual({ merchantKey: `iban:${KLARNA_IBAN}`, payee: 'Klarna Bank AB', label: 'Klarna', route: null });
  // No: nothing to keep, so the row still waits for a category.
  await answerPayLater(db, q.id, false, NOW);
  expect((await db.select().from(transactions)).map((t) => [t.categoryId, t.needsReview])).toEqual([[null, 1]]);
  await categoriseMerchants(db, [`iban:${KLARNA_IBAN}`], { fetchImpl: classifierFetch(() => undefined, [], () => [{ merchant_key: 'ref:1', display_name: 'Klarna', category: 'Buy-now-pay-later', subcategory: null, confidence: 0.95 }]) });
  expect((await db.select().from(transactions)).map((t) => [t.categoryId, t.needsReview])).toEqual([[null, 1]]);
  expect(await questions(db)).toHaveLength(1);
});

// Review fix (Task 8b): the liability is named after the provider whichever way the owner confirms — the Jev
// provider answer when known, else the display name through the same provider normalisation.
describe('the liability is named after the provider on every path', () => {
  const liabilityNames = async (db: Db) => (await listLiabilities(db)).map((l) => [l.label, l.provider]);

  test('Yes, the CategoryPicker and the automatic 0.90 all make "Klarna"', async () => {
    const viaYes = await setup();
    await postProcessNew(viaYes.db, (await insertTransactions(viaYes.db, [ibanDebit(viaYes.acc, 'k1', '2026-08-01')])).inserted, { fetchImpl: classifierFetch(payLater(0.6), []) });
    await answerPayLater(viaYes.db, (await questions(viaYes.db))[0].id, true, NOW);

    const viaPicker = await setup();
    const { inserted } = await insertTransactions(viaPicker.db, [ibanDebit(viaPicker.acc, 'k1', '2026-08-01')]);
    await postProcessNew(viaPicker.db, inserted, { fetchImpl: classifierFetch(payLater(0.6), []) });
    await changeCategory(viaPicker.db, { txId: inserted[0], categoryId: await openstaand(viaPicker.db), applyToEarlier: false });

    const auto = await setup();
    await postProcessNew(auto.db, (await insertTransactions(auto.db, [ibanDebit(auto.acc, 'k1', '2026-08-01')])).inserted, { fetchImpl: classifierFetch(payLater(0.9), []) });

    for (const db of [viaYes.db, viaPicker.db, auto.db]) expect(await liabilityNames(db)).toEqual([['Klarna', 'klarna']]);
  });

  test('the Jev provider answer names it even when the bank\'s name does not say so', async () => {
    const { db, acc } = await setup();
    const odd = row(acc, 'r1', '2026-08-01', { descriptionRaw: 'SEPA Incasso algemeen doorlopend Naam: AR SERVICES GMBH Omschrijving: Termijn 1', counterpartyIban: 'DE89370400440532013000', counterpartyName: 'AR Services GmbH' });
    const riverty: Pick = (id) => (id.endsWith('_credit') ? { yes: 0.6 } : id.endsWith('_provider') ? { choice: 'riverty', confidence: 0.9 } : { choice: 'lening', confidence: 0.7 });
    const { inserted } = await insertTransactions(db, [odd]);
    await postProcessNew(db, inserted, { fetchImpl: classifierFetch(riverty, []) });
    await changeCategory(db, { txId: inserted[0], categoryId: await openstaand(db), applyToEarlier: false });
    expect(await liabilityNames(db)).toEqual([['Riverty', 'riverty']]);
  });

  test('without a provider answer: the display name through the provider normalisation, else the name itself', async () => {
    mockKeys.clear(); // no Jev, no model: the owner files the rows by hand
    const { db, acc } = await setup();
    const { inserted } = await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01'), row(acc, 'm1', '2026-08-02', { descriptionRaw: 'SEPA Incasso Naam: Mijn Krediet BV', counterpartyIban: 'NL91ABNA0417164300', counterpartyName: 'Mijn Krediet BV' })]);
    await postProcessNew(db, inserted, {});
    for (const id of inserted) await changeCategory(db, { txId: id, categoryId: await openstaand(db), applyToEarlier: false });
    expect((await liabilityNames(db)).sort()).toEqual([['Klarna', 'klarna'], ['Mijn Krediet BV', 'mijn krediet bv']]);
  });
});

import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { listLiabilities } from '@/data/repos/liabilities';
import { changeCategory } from '@/data/repos/rules';
import { alerts, categories, liabilities, liabilityPayments, merchantRules, transactions } from '@/data/schema';
import { postProcessNew } from '@/services/sync/postProcess';
import { setTaskConfig } from '@/integrations/llm/settings';
import { jevFetch, type Pick } from '@/test-utils/jevFetch';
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
  if (id.endsWith('_credit')) return { noul: yes };
  if (id.endsWith('_provider')) return { choice: 'klarna', confidence: 0.93 };
  return { choice: 'lening', confidence: 0.7 };
};

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  return { db, acc };
}
const openstaand = async (db: Db) => (await db.select().from(categories).where(eq(categories.key, 'openstaand')))[0].id;

test('an iban: Klarna direct debit at 0.90 → openstaand as "Klarna", and its liability follows the debits', async () => {
  const { db, acc } = await setup();
  const sent: any[] = [];
  const f = jevFetch(payLater(0.9), sent);
  const { inserted } = await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')]);
  const r = await postProcessNew(db, inserted, { fetchImpl: f });
  const [tx] = await db.select().from(transactions);
  expect([tx.merchantKey, tx.categoryId, tx.needsReview, tx.displayName]).toEqual([`iban:${KLARNA_IBAN}`, await openstaand(db), 0, 'Klarna']);
  expect((await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, `iban:${KLARNA_IBAN}`)))[0]).toMatchObject({ displayName: 'Klarna', source: 'llm', promptVersion: 'paylater.jev@v1', confidence: 0.9 });
  expect(r.liabilities).toEqual({ created: 1, payments: 1 });

  // The pay-later request: display name, PII-stripped descriptions, amounts and dates — never an IBAN or a name.
  const credit = sent.find((b) => 'm0_credit' in b.questions);
  expect(credit.state.m0).toEqual({ payee: 'Klarna Bank AB', descriptions: [expect.stringContaining('Omschrijving: Termijn')], payments: [{ date: '2026-08-01', amount: -49.95 }] });
  expect(JSON.stringify(credit)).not.toMatch(/NL12DEUT|NL00ABNA|de Vries/);

  // The next debit reaches the rule directly (no Jev call) and pays the same liability.
  const calls = sent.length;
  const { inserted: next } = await insertTransactions(db, [ibanDebit(acc, 'k2', '2026-09-01')]);
  expect((await postProcessNew(db, next, { fetchImpl: f })).liabilities).toEqual({ created: 0, payments: 1 });
  expect(sent).toHaveLength(calls);
  expect((await listLiabilities(db)).map((l) => [l.label, l.provider, l.needsBalance])).toEqual([['Klarna', 'klarna', true]]);
  // The balance is never written by AI: it stays for the owner (0 until entered).
  expect((await db.select().from(liabilities))[0].currentBalanceCents).toBe(0);
});

test('at 0.60 → openstaand with review, and no liability until the owner confirms', async () => {
  const { db, acc } = await setup();
  const f = jevFetch(payLater(0.6), []);
  const { inserted } = await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')]);
  expect((await postProcessNew(db, inserted, { fetchImpl: f })).liabilities).toEqual({ created: 0, payments: 0 });
  const [tx] = await db.select().from(transactions);
  expect([tx.categoryId, tx.needsReview]).toEqual([await openstaand(db), 1]);
  const { inserted: next } = await insertTransactions(db, [ibanDebit(acc, 'k2', '2026-09-01')]);
  expect((await postProcessNew(db, next, { fetchImpl: f })).liabilities).toEqual({ created: 0, payments: 0 });
  expect(await db.select().from(liabilities)).toEqual([]);
  expect(await db.select().from(alerts)).toEqual([]);

  // The owner confirms "Openstaand": the liability and its balance question follow, with both debits.
  await changeCategory(db, { txId: next[0], categoryId: await openstaand(db), applyToEarlier: false });
  expect((await listLiabilities(db)).map((l) => [l.label, l.needsBalance])).toEqual([['Klarna', true]]);
  expect(await db.select().from(liabilityPayments)).toHaveLength(2);
  expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['liability_needs_balance']);
  expect((await db.select().from(transactions)).map((t) => t.needsReview)).toEqual([0, 0]);
});

test('below 0.50 nothing changes: the category answer decides', async () => {
  const { db, acc } = await setup();
  const { inserted } = await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')]);
  const r = await postProcessNew(db, inserted, { fetchImpl: jevFetch(payLater(0.3), []) });
  expect(r.liabilities).toEqual({ created: 0, payments: 0 });
  const lening = (await db.select().from(categories).where(eq(categories.key, 'lening')))[0].id;
  expect((await db.select().from(transactions))[0]).toMatchObject({ categoryId: lening, needsReview: 1 });
});

test('"KLARNA BANK AB" (a name: variant no seed rule matches) is detected the same way', async () => {
  const { db, acc } = await setup();
  const { inserted } = await insertTransactions(db, [nameDebit(acc, 'n1', '2026-08-01')]);
  const r = await postProcessNew(db, inserted, { fetchImpl: jevFetch(payLater(0.9), []) });
  const [tx] = await db.select().from(transactions);
  expect([tx.merchantKey, tx.categoryId, tx.displayName]).toEqual(['name:KLARNA BANK AB', await openstaand(db), 'Klarna']);
  expect(r.liabilities).toEqual({ created: 1, payments: 1 });
  expect((await listLiabilities(db)).map((l) => [l.label, l.provider])).toEqual([['Klarna', 'klarna']]);
});

// Review fix: without a TypeSafe key the model prompt (categorise@v2) offers Openstaand and routes Klarna, Riverty,
// in3, AfterPay and Billink there instead of "Loan repayment", so the same liability flow runs.
test('no Jev key, a model set up: a Klarna IBAN direct debit is categorised openstaand and the liability follows', async () => {
  mockKeys.clear();
  mockKeys.set('deepseek', 'sk');
  const { db, acc } = await setup();
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const bodies: any[] = [];
  const model = (body: any) => { bodies.push(body); return [{ merchant_key: 'ref:1', display_name: 'Klarna', category: 'Buy-now-pay-later', subcategory: null, confidence: 0.95 }]; };
  const { inserted } = await insertTransactions(db, [ibanDebit(acc, 'k1', '2026-08-01')]);
  const r = await postProcessNew(db, inserted, { fetchImpl: jevFetch(() => undefined, [], model) });
  const prompt = JSON.stringify(bodies[0].messages);
  expect(prompt).toContain('Buy-now-pay-later');
  expect(prompt).toMatch(/Klarna, Riverty, in3, AfterPay, Billink[^"]*→ \\"Buy-now-pay-later\\"/);
  expect(prompt).not.toMatch(/NL12DEUT/);
  const [tx] = await db.select().from(transactions);
  expect([tx.categoryId, tx.displayName, tx.promptVersion]).toEqual([await openstaand(db), 'Klarna', 'categorise@v2']);
  expect(r.liabilities).toEqual({ created: 1, payments: 1 });
  expect((await listLiabilities(db)).map((l) => [l.label, l.provider])).toEqual([['Klarna', 'klarna']]);
});

import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { getPurchase, insertPurchase, type PurchaseInput } from '@/data/repos/purchases';
import { getSetting } from '@/data/repos/settings';
import { llmCalls, transactions } from '@/data/schema';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { isIntermediary, rematchPurchases } from '../match';
import { ORDER_MATCH_TASK } from '../matchQuestions';

// M1 (Jev everywhere, spec §3): a mail order meets its bank payment. Every debit that passes today's amount (±1 cent)
// and date (±5 days) filters is asked about: "is this bank payment the payment for this order?" (yes/no, one fan-out
// request). The highest answer at act (≥ 0.80) is merged; the best in the ask band (0.50–0.80) sends the purchase to
// the review list; below, nothing. The same name on the bank row stays the fast path; the intermediary list is only
// today's fallback. An answer is kept per purchase and bank row, never asked again. Without a key, today's matching.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : null) }));
beforeEach(() => { mockKey = 'ts-key'; });

const NOW = new Date('2026-09-20T10:00:00Z');

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'enablebanking', currency: 'EUR' });
  const purchase = (o: Partial<PurchaseInput> = {}) => insertPurchase(db, {
    source: 'mail', merchant: 'Atelier Noor', merchantKey: 'name:ATELIER NOOR', orderId: '88213', purchasedAt: '2026-09-11', totalCents: 4500,
    paymentMethod: 'card', categoryId: null, messageRef: 'gmail_api:1:m1', rawJson: null, dedupeHash: `mail:${o.orderId ?? '88213'}`, items: [{ name: 'Keramiek mok', qty: 2, lineTotalCents: 4500 }], ...o,
  }, NOW);
  const bank = async (o: Partial<typeof transactions.$inferInsert> = {}) => (await insertTransactions(db, [{
    accountId, bookingDate: '2026-09-12', amountCents: -4500, currency: 'EUR', counterpartyName: 'SumUp *Handgemaakt', descriptionRaw: 'BEA, Betaalpas SumUp *Handgemaakt,PAS123 NR:X1Y2 12.09.26 Amsterdam',
    merchantKey: 'name:SUMUP HANDGEMAAKT', displayName: 'SumUp *Handgemaakt', source: 'enablebanking', dedupeHash: `eb:${Math.random()}`, needsReview: 0, createdAt: 't', ...o,
  }])).inserted[0];
  return { db, purchase, bank };
}
type Db = Awaited<ReturnType<typeof setup>>['db'];
const txRow = async (db: Db, id: number) => (await db.select().from(transactions).where(eq(transactions.id, id)))[0];
const yes = (v: number): Pick => (id) => (/^m\d+$/.test(id) ? { yes: v } : undefined);
const MOLLIE = { counterpartyName: 'Mollie Payments B.V.', displayName: 'Mollie Payments B.V.', merchantKey: 'name:MOLLIE PAYMENTS B.V.', descriptionRaw: 'MOLLIE 1027443188 Webwinkel' };

describe('M1: order ↔ payment', () => {
  test('Review Focus 4: a SumUp card payment for a mail order is matched, with no intermediary regex', async () => {
    const { db, purchase, bank } = await setup();
    const id = await purchase();
    const bankId = await bank();
    expect(isIntermediary('SumUp *Handgemaakt', '')).toBe(false); // not on the list
    const sent: any[] = [];
    expect(await rematchPurchases(db, [bankId], { classifierFetch: classifierFetch(yes(0.9), sent) })).toEqual({ matched: 1, upgraded: 1 });
    expect(await getPurchase(db, id)).toMatchObject({ status: 'matched', transactionId: bankId });
    // The card terminal's name says nothing about the shop: the row takes the shop's name, as an intermediary's does.
    expect(await txRow(db, bankId)).toMatchObject({ displayName: 'Atelier Noor', merchantKey: 'name:ATELIER NOOR' });
    expect(sent[0].state.m0).toEqual({
      order: { shop: 'Atelier Noor', date: '2026-09-11', total: 45, items: ['Keramiek mok'] },
      payment: { payee: 'SumUp *Handgemaakt', description: expect.stringContaining('SumUp *Handgemaakt'), amount: 45, date: '2026-09-12' },
    });
    expect(sent[0].questions.m0.kind).toBe('yesno');
    expect((await db.select().from(llmCalls)).map((c) => [c.task, c.promptVersion])).toEqual([['orderMatch', 'orderMatch.jev@v1']]);
    expect(CLASSIFIER_TASKS).toContain(ORDER_MATCH_TASK);
  });

  test('two candidates: the higher answer at act wins', async () => {
    const { db, purchase, bank } = await setup();
    const id = await purchase();
    const sumup = await bank();
    const mollie = await bank(MOLLIE);
    const pick: Pick = (qid, _q, state) => (/^m\d+$/.test(qid) ? { yes: state[qid].payment.payee.startsWith('SumUp') ? 0.93 : 0.85 } : undefined);
    const sent: any[] = [];
    expect((await rematchPurchases(db, undefined, { classifierFetch: classifierFetch(pick, sent) })).matched).toBe(1);
    expect(sent).toHaveLength(1); // one request for both pairs
    expect(Object.keys(sent[0].questions)).toHaveLength(2);
    expect((await getPurchase(db, id))!.transactionId).toBe(sumup);
    expect((await txRow(db, mollie)).displayName).toBe('Mollie Payments B.V.');
  });

  // orderMatch merges from 0.90 (config/classifier.json, calibrated on live Jev answers in Task 9).
  test.each([
    [0.9, 'matched'],
    [0.89, 'needs_review'],
    [0.5, 'needs_review'],
    [0.49, 'pending'],
  ] as const)('band edge %s → %s', async (v, status) => {
    const { db, purchase, bank } = await setup();
    const id = await purchase();
    await bank();
    await rematchPurchases(db, undefined, { classifierFetch: classifierFetch(yes(v), []) });
    expect((await getPurchase(db, id))!.status).toBe(status);
  });

  test('an answer is kept: the next sync reads it and asks nothing', async () => {
    const { db, purchase, bank } = await setup();
    const id = await purchase();
    await bank();
    await rematchPurchases(db, undefined, { classifierFetch: classifierFetch(yes(0.6), []) });
    const sent: any[] = [];
    await rematchPurchases(db, undefined, { classifierFetch: classifierFetch(yes(0.99), sent) });
    expect(sent).toEqual([]);
    expect((await getPurchase(db, id))!.status).toBe('needs_review');
  });

  test('the same name on the bank row stays the fast path: no call', async () => {
    const { db, purchase, bank } = await setup();
    const id = await purchase({ merchant: 'bol.com', merchantKey: 'name:BOL.COM', orderId: '1', dedupeHash: 'mail:1' });
    const bankId = await bank({ counterpartyName: 'Bol.com B.V.', displayName: 'Bol.com B.V.', merchantKey: 'iban:NL00RABO0123456789', descriptionRaw: 'bol.com 1' });
    const sent: any[] = [];
    await rematchPurchases(db, undefined, { classifierFetch: classifierFetch(yes(0.01), sent) });
    expect(sent).toEqual([]);
    expect(await getPurchase(db, id)).toMatchObject({ status: 'matched', transactionId: bankId });
  });

  test('a private payee is withheld: no name, no IBAN in the request', async () => {
    const { db, purchase, bank } = await setup();
    await purchase();
    await bank({ counterpartyName: 'Jan de Vries', displayName: 'Jan de Vries', merchantKey: 'iban:NL11INGB0001234567', descriptionRaw: 'SEPA Overboeking IBAN: NL11INGB0001234567 Naam: Jan de Vries Omschrijving: bestelling 88213' });
    const sent: any[] = [];
    await rematchPurchases(db, undefined, { classifierFetch: classifierFetch(yes(0.2), sent) });
    expect(JSON.stringify(sent)).not.toMatch(/Jan|Vries|NL11INGB|iban:/);
    expect(sent[0].state.m0.payment.payee).toBe(NAME_WITHHELD);
  });
});

describe('M1: without the classifier, today\'s matching', () => {
  const never = (async () => { throw new Error('the classifier must not be called'); }) as unknown as typeof fetch;

  test('no key: the SumUp payment is not matched; a Mollie one is, by the intermediary list', async () => {
    mockKey = null;
    const { db, purchase, bank } = await setup();
    const id = await purchase();
    await bank();
    expect(await rematchPurchases(db, undefined, { classifierFetch: never })).toEqual({ matched: 0, upgraded: 0 });
    expect((await getPurchase(db, id))!.status).toBe('pending');
    const mollie = await bank(MOLLIE);
    expect(await rematchPurchases(db, undefined, { classifierFetch: never })).toEqual({ matched: 1, upgraded: 1 });
    expect((await getPurchase(db, id))!.transactionId).toBe(mollie);
    expect(await db.select().from(llmCalls)).toEqual([]);
  });

  test.each(['network', 401] as const)('classifier %s: today\'s scoring decides', async (failure) => {
    const { db, purchase, bank } = await setup();
    const id = await purchase();
    const mollie = await bank(MOLLIE);
    await rematchPurchases(db, undefined, { classifierFetch: failingClassifierFetch(failure === 'network' ? 'network' : 'auth') });
    expect((await getPurchase(db, id))!.transactionId).toBe(mollie);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });
});

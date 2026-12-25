import { eq, sql } from 'drizzle-orm';
import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { getSetting, setSetting } from '@/data/repos/settings';
import { alerts, categories, commitments, llmCalls } from '@/data/schema';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { evaluateAlerts } from '@/services/alerts/evaluateAlerts';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { answerQuestion } from '@/services/alerts/answers';
import { alertCopy } from '@/services/alerts/copy';
import type { Extraction } from '../extract';
import { applyInvoice, matchInvoice } from '../match';
import { INVOICE_MATCH_TASK } from '../invoiceQuestions';

// H2 (Jev everywhere, spec §2): an invoice mail whose sender or merchant is not a fixed cost's exact name. Today's
// exact-name rule stays the fast path; else the classifier chooses among the active fixed costs (or `none`). At act
// (≥ 0.80) the amount is updated as today (2 % rule, commitment_amount_changed); at ask (0.50–0.80) the Inbox asks
// "Does this invoice of € … belong to …?" first (invoice_match_question, once per invoice): Yes updates, No is kept
// for that sender and fixed cost and never asked again. Mail check on (consent) and a key only.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : 'sk') }));
beforeEach(() => { mockKey = 'ts-key'; });

const NOW = new Date('2026-09-20T10:00:00Z');
const invoice = (o: Partial<Extraction> = {}): Extraction => ({ kind: 'invoice', merchant: 'Vattenfall Klantenservice', order_id: 'F-2026-0912', purchased_at: '2026-09-18', total_cents: 9700, currency: 'EUR', payment_method: 'unknown', items: [], bnpl: null, subscription: { period_start: '2026-09-01', period_end: '2026-09-30' }, refund_of_order_id: null, confidence: 0.9, ...o });

async function setup(opts: { check?: boolean } = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  if (opts.check !== false) await setSetting(db, 'mailTriage', true);
  const cat = async (key: string) => (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)))[0].id;
  const add = async (label: string, amountCents: number, merchantKey: string, key = 'abonnementen') => (await db.insert(commitments).values({ label, amountCents, cadence: 'monthly', dueDay: 6, categoryId: await cat(key), confirmed: 1, merchantKey }).returning({ id: commitments.id }))[0].id;
  // The energy fixed cost was confirmed from its bank debits: "Energie" under the direct debit's name, so neither the
  // invoice's merchant nor its sender is its exact name.
  const energy = await add('Energie', 8500, 'name:VATTENFALL SALES NEDERLAND', 'wonen');
  const netflix = await add('Netflix', 1200, 'name:NETFLIX.COM');
  const rent = await add('Jan de Vries', 95000, 'iban:NL11INGB0001234567', 'wonen');
  return { db, energy, netflix, rent };
}
type Db = Awaited<ReturnType<typeof setup>>['db'];
const amount = async (db: Db, id: number) => (await db.select().from(commitments).where(eq(commitments.id, id)))[0].amountCents;
const questions = async (db: Db) => (await db.select().from(alerts)).filter((a) => a.kind === 'invoice_match_question');
const pickCost = (id: number | 'none', confidence: number): Pick => (qid) => (qid === 'invoice' ? { choice: id === 'none' ? 'none' : `c${id}`, confidence } : undefined);

describe('H2: Review Focus 2', () => {
  test('Vattenfall Klantenservice, € 12 more than the fixed cost, at 0.60: a question first, the amount unchanged', async () => {
    const { db, energy } = await setup();
    const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
    // The direct debit it was confirmed from: it shows that the name is a company's.
    await insertTransactions(db, [{ accountId, bookingDate: '2026-08-06', amountCents: -8500, currency: 'EUR', descriptionRaw: 'SEPA Incasso algemeen doorlopend   Naam: Vattenfall Sales Nederland   Machtiging: 1', merchantKey: 'name:VATTENFALL SALES NEDERLAND', source: 'camt', dedupeHash: 'energy', needsReview: 0, createdAt: 't' }]);
    const sent: any[] = [];
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: classifierFetch(pickCost(energy, 0.6), sent) });
    expect(await amount(db, energy)).toBe(8500);
    expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['invoice_match_question']);
    const [q] = await questions(db);
    expect(q).toMatchObject({ severity: 'info', scheduledFor: null, acknowledgedAt: null });
    expect(JSON.parse(q.payloadJson)).toMatchObject({ commitmentId: energy, label: 'Energie', fromCents: 8500, toCents: 9700, sender: 'Vattenfall' });
    expect(alertCopy('invoice_match_question', JSON.parse(q.payloadJson), 'en')).toEqual({ title: 'Does this invoice of €97 belong to Energy?', body: 'In an e-mail from Vattenfall.', action: null });
    expect(alertCopy('invoice_match_question', JSON.parse(q.payloadJson), 'nl')).toEqual({ title: 'Hoort deze factuur van € 97 bij Energie?', body: 'Uit een mail van Vattenfall.', action: null });
    expect(alertCopy('invoice_match_question', JSON.parse(q.payloadJson), 'ar').title).toContain('هل تعود هذه الفاتورة بقيمة');
    // The state is the invoice; the options are the active fixed costs and `none`; a person's name is withheld.
    expect(sent[0].state).toEqual({ invoice: { merchant: 'Vattenfall Klantenservice', sender: 'Vattenfall', total: 97, period: { from: '2026-09-01', to: '2026-09-30' } } });
    expect(sent[0].questions.invoice.options[`c${energy}`]).toEqual({ facts: { label: 'Energie', category: 'wonen', amount: 85, cadence: 'monthly' } });
    expect(Object.keys(sent[0].questions.invoice.options).pop()).toBe('none');
    expect(JSON.stringify(sent)).not.toMatch(/Jan de Vries|NL11INGB/);
    expect(Object.values<any>(sent[0].questions.invoice.options).map((o) => o.facts?.label)).toContain(NAME_WITHHELD);
    expect((await db.select().from(llmCalls)).map((c) => [c.task, c.promptVersion])).toEqual([['invoiceMatch', 'invoiceMatch.jev@v1']]);
    expect(CLASSIFIER_TASKS).toContain(INVOICE_MATCH_TASK);
  });

  test('the question is raised once per invoice', async () => {
    const { db, energy } = await setup();
    const f = classifierFetch(pickCost(energy, 0.6), []);
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: f });
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: f });
    expect(await questions(db)).toHaveLength(1);
  });

  test('Yes applies today\'s update and its alert; the question is answered', async () => {
    const { db, energy } = await setup();
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: classifierFetch(pickCost(energy, 0.6), []) });
    const [q] = await questions(db);
    await answerQuestion(db, q.id, true, NOW);
    expect(await amount(db, energy)).toBe(9700);
    const rows = await db.select().from(alerts);
    expect(rows.map((a) => [a.kind, a.acknowledgedAt != null])).toEqual([['invoice_match_question', true], ['commitment_amount_changed', false]]);
    expect(JSON.parse(rows[1].payloadJson)).toEqual({ label: 'Energie', fromCents: 8500, toCents: 9700, route: '/plan/fixed' });
  });

  test('No keeps the amount and is never asked again, for this or a later invoice from the sender', async () => {
    const { db, energy } = await setup();
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: classifierFetch(pickCost(energy, 0.6), []) });
    const [q] = await questions(db);
    await answerQuestion(db, q.id, false, NOW);
    expect(await amount(db, energy)).toBe(8500);
    expect((await questions(db))[0].acknowledgedAt).not.toBeNull();
    const sent: any[] = [];
    await applyInvoice(db, invoice({ order_id: 'F-2026-1012', total_cents: 9900, subscription: { period_start: '2026-10-01', period_end: '2026-10-31' } }), 'Vattenfall', NOW, { classifierFetch: classifierFetch(pickCost(energy, 0.95), sent) });
    expect(await questions(db)).toHaveLength(1);
    expect(await amount(db, energy)).toBe(8500);
    // The fixed cost the owner said No to is not offered for this sender again.
    expect(sent.flatMap((r) => Object.keys(r.questions.invoice.options))).not.toContain(`c${energy}`);
  });
});

describe('H2: bands and the fast path', () => {
  test.each([
    [0.8, 9700, 0],
    [0.79, 8500, 1],
    [0.5, 8500, 1],
    [0.49, 8500, 0],
  ] as const)('band edge %s: the amount becomes %s, %s question(s)', async (confidence, cents, asked) => {
    const { db, energy } = await setup();
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: classifierFetch(pickCost(energy, confidence), []) });
    expect(await amount(db, energy)).toBe(cents);
    expect(await questions(db)).toHaveLength(asked);
  });

  test('matchInvoice returns the fixed cost and its band; `none` gives null', async () => {
    const { db, energy } = await setup();
    expect(await matchInvoice(db, invoice(), 'Vattenfall', { fetch: classifierFetch(pickCost(energy, 0.6), []) })).toEqual({ commitmentId: energy, band: 'ask' });
    expect(await matchInvoice(db, invoice(), 'Vattenfall', { fetch: classifierFetch(pickCost('none', 0.99), []) })).toBeNull();
  });

  test('the exact-name fast path is unchanged: no classifier call', async () => {
    const { db, netflix } = await setup();
    const sent: any[] = [];
    await applyInvoice(db, invoice({ merchant: 'Netflix', total_cents: 1399 }), 'Netflix', NOW, { classifierFetch: classifierFetch(pickCost('none', 0.99), sent) });
    expect(sent).toEqual([]);
    expect(await amount(db, netflix)).toBe(1399);
    expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['commitment_amount_changed']);
  });

  test('within 2 % of every fixed cost: nothing to change, nothing asked', async () => {
    const { db, energy } = await setup();
    const sent: any[] = [];
    await db.update(commitments).set({ amountCents: 9700 }).where(eq(commitments.id, energy));
    await db.delete(commitments).where(eq(commitments.label, 'Netflix'));
    await db.delete(commitments).where(eq(commitments.label, 'Jan de Vries'));
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: classifierFetch(pickCost(energy, 0.6), sent) });
    expect(sent).toEqual([]);
    expect(await db.select().from(alerts)).toEqual([]);
  });
});

describe('H2: without the classifier, today\'s behaviour', () => {
  const never = (async () => { throw new Error('the classifier must not be called'); }) as unknown as typeof fetch;

  test('no key: an invoice without an exact name changes nothing and sends nothing', async () => {
    mockKey = null;
    const { db, energy } = await setup();
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: never });
    expect(await amount(db, energy)).toBe(8500);
    expect(await db.select().from(alerts)).toEqual([]);
    expect(await db.select().from(llmCalls)).toEqual([]);
  });

  test('the mail check off (no consent): no call', async () => {
    const { db, energy } = await setup({ check: false });
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: never });
    expect(await amount(db, energy)).toBe(8500);
    expect(await db.select().from(alerts)).toEqual([]);
  });

  test.each(['network', 401] as const)('classifier %s: nothing changes', async (failure) => {
    const { db, energy } = await setup();
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: failingClassifierFetch(failure === 'network' ? 'network' : 'auth') });
    expect(await amount(db, energy)).toBe(8500);
    expect(await db.select().from(alerts)).toEqual([]);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });
});

// C10: a fixed cost's new price is said once. The invoice names the cost, a debit only suggests it: the invoice wins.
describe('an invoice and a price rise about the same change', () => {
  const PAID = new Date('2026-09-07T10:00:00+02:00');
  async function debit(db: Db, merchantKey: string, cents: number) {
    const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
    const [tx] = (await insertTransactions(db, [{ accountId, bookingDate: '2026-09-06', amountCents: -cents, currency: 'EUR', counterpartyName: 'x', descriptionRaw: 'x', merchantKey, source: 'camt', dedupeHash: `d${cents}`, needsReview: 0, createdAt: 't' }])).inserted;
    await evaluateAlerts(db, PAID, { newTransactionIds: [tx] });
  }
  const KINDS = ['commitment_price_rise', 'commitment_amount_changed', 'invoice_match_question'];
  const told = async (db: Db) => (await db.select().from(alerts)).filter((a) => KINDS.includes(a.kind)).map((a) => [a.kind, a.acknowledgedAt == null ? 'open' : 'closed']).sort();
  const netflixInvoice = invoice({ merchant: 'Netflix', total_cents: 1399 });

  test('debit first, then the invoice: the cost is updated, the row closes and nothing is said twice', async () => {
    const { db, netflix } = await setup();
    await debit(db, 'name:NETFLIX.COM', 1399);
    await applyInvoice(db, netflixInvoice, 'Netflix', NOW);
    expect(await amount(db, netflix)).toBe(1399);
    expect(await told(db)).toEqual([['commitment_price_rise', 'closed']]);
  });

  test('a rise closed as a one-off, then an invoice for that amount: the cost is updated and the owner is told', async () => {
    const { db, netflix } = await setup();
    await debit(db, 'name:NETFLIX.COM', 2500);
    await debit(db, 'name:NETFLIX.COM', 1200); // the normal payment: the larger one was extra
    expect(await told(db)).toEqual([['commitment_price_rise', 'closed']]);
    await applyInvoice(db, invoice({ merchant: 'Netflix', total_cents: 2500 }), 'Netflix', NOW);
    expect(await amount(db, netflix)).toBe(2500);
    expect(await told(db)).toEqual([['commitment_amount_changed', 'open'], ['commitment_price_rise', 'closed']]);
  });

  test('a rise already read does not silence the invoice', async () => {
    const { db, netflix } = await setup();
    await debit(db, 'name:NETFLIX.COM', 1399);
    await db.update(alerts).set({ acknowledgedAt: 't' }).where(eq(alerts.kind, 'commitment_price_rise'));
    await applyInvoice(db, netflixInvoice, 'Netflix', NOW);
    expect(await amount(db, netflix)).toBe(1399);
    expect(await told(db)).toEqual([['commitment_amount_changed', 'open'], ['commitment_price_rise', 'closed']]);
  });

  test('a rise from another amount is another change: the invoice says it', async () => {
    const { db, netflix } = await setup();
    await debit(db, 'name:NETFLIX.COM', 1399);
    await db.update(commitments).set({ amountCents: 1100 }).where(eq(commitments.id, netflix));
    await applyInvoice(db, netflixInvoice, 'Netflix', NOW);
    expect(await told(db)).toEqual([['commitment_amount_changed', 'open'], ['commitment_price_rise', 'closed']]);
  });

  test('an invoice update closes every open rise of that cost', async () => {
    const { db, netflix } = await setup();
    await debit(db, 'name:NETFLIX.COM', 1599);
    await applyInvoice(db, netflixInvoice, 'Netflix', NOW);
    expect(await told(db)).toEqual([['commitment_amount_changed', 'open'], ['commitment_price_rise', 'closed']]);
    expect(await amount(db, netflix)).toBe(1399);
  });

  test('invoice first, then the debit: one message', async () => {
    const { db } = await setup();
    await applyInvoice(db, netflixInvoice, 'Netflix', NOW);
    await debit(db, 'name:NETFLIX.COM', 1399);
    expect(await told(db)).toEqual([['commitment_amount_changed', 'open']]);
  });

  test('invoice question first, then the debit: only the question', async () => {
    const { db, energy } = await setup();
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: classifierFetch(pickCost(energy, 0.6), []) });
    await debit(db, 'name:VATTENFALL SALES NEDERLAND', 9700);
    expect(await told(db)).toEqual([['invoice_match_question', 'open']]);
  });

  test('debit first, then the invoice question: the price rise closes, and no No is kept', async () => {
    const { db, energy } = await setup();
    await debit(db, 'name:VATTENFALL SALES NEDERLAND', 9700);
    expect(await told(db)).toEqual([['commitment_price_rise', 'open']]);
    await applyInvoice(db, invoice(), 'Vattenfall', NOW, { classifierFetch: classifierFetch(pickCost(energy, 0.6), []) });
    expect(await told(db)).toEqual([['commitment_price_rise', 'closed'], ['invoice_match_question', 'open']]);
    expect(await db.values(sql`select key from settings where key like 'question.no:%'`)).toEqual([]);
    const [q] = await questions(db);
    await answerQuestion(db, q.id, true, NOW);
    expect(await amount(db, energy)).toBe(9700);
    expect(await told(db)).toEqual([['commitment_amount_changed', 'open'], ['commitment_price_rise', 'closed'], ['invoice_match_question', 'closed']]);
  });
});

import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount } from '@/data/repos/import';
import { insertMailAccount, upsertSender } from '@/data/repos/mail';
import { listLiabilities } from '@/data/repos/liabilities';
import { getSetting, setSetting } from '@/data/repos/settings';
import { alerts, liabilityPurchases, llmCalls, purchases, receipts } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { runEval } from '@/integrations/classifier/eval/run';
import { areaById } from '@/integrations/classifier/eval/areas';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { readSender } from '../sync';
import { decideMethod } from '../methodCheck';
import { METHOD_OPTIONS, methodQuestion } from '../extractQuestions';
import type { MailHeader, MailMessage, MailProvider } from '../types';

// M3 (Jev everywhere, spec §3): Jev checks the payment method the model read from an order mail. ≥ 0.80 a
// different answer wins; 0.50–0.80 a disagreement about a debt sends the purchase to review, no debt. Only with the
// mail check on (consent) and a key; otherwise, and when Jev fails, the model's field as today.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : 'sk') }));
beforeEach(() => { mockKey = 'ts-key'; });

const NOW = new Date('2026-09-20T10:00:00Z');
const fx = (n: string) => require(`../../../../tests/fixtures/mail/${n}.json`) as { message: MailMessage };
const bolLlm = () => require('../../../../tests/fixtures/mail/llm/bol-order.json') as any[];
const paidWith = (method: string) => bolLlm().map((e) => ({ ...e, payment_method: method, bnpl: method === 'klarna' ? e.bnpl : null }));
const header = (m: MailMessage): MailHeader => ({ id: m.id, from: m.from, subject: m.subject, receivedAt: m.receivedAt });
const provider = (m: MailMessage): MailProvider => ({ id: 'gmail_api', profile: async () => ({ address: 'jan@gmail.com' }), listHeaders: async (_t, q) => (q.subjectKeywords ? [] : [header(m)]), getMessage: async () => m });
const model = (reply: unknown) => (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(reply) } }] }) })) as unknown as typeof fetch;

async function setup(opts: { check?: boolean } = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'enablebanking', currency: 'EUR' });
  await insertMailAccount(db, { provider: 'gmail_api', address: 'jan@gmail.com', display: 'j•••@gmail.com', status: 'connected', secretRef: 'mail.token.1', createdAt: 't' });
  const sender = await upsertSender(db, { addressPattern: 'noreply@bol.com', displayName: 'bol.com', kindHint: 'purchase', status: 'active', seeded: 1 }, 't');
  if (opts.check !== false) await setSetting(db, 'mailTriage', true);
  return { db, sender };
}
const method = (choice: string, confidence: number): Pick => (id) => (/^o\d+$/.test(id) ? { choice, confidence } : undefined);
async function read(modelSays: string, jev: typeof fetch | undefined, opts: { check?: boolean } = {}) {
  const { db, sender } = await setup(opts);
  await readSender(db, sender, NOW, { provider: provider(fx('bol-order').message), tokenFor: async () => 'tok', fetchImpl: model(paidWith(modelSays)), triageFetch: jev });
  const [p] = await db.select().from(receipts);
  const debts = await listLiabilities(db, NOW);
  return { db, p, debts };
}

describe('M3: the payment method', () => {
  test('the model says card, Jev says Klarna at 0.9: a Klarna debt', async () => {
    const sent: any[] = [];
    const { db, p, debts } = await read('card', classifierFetch(method('klarna', 0.9), sent));
    expect(debts.map((l) => l.provider)).toEqual(['klarna']);
    expect(p).toMatchObject({ paymentMethod: 'klarna', transactionId: expect.any(Number) });
    expect((await db.select().from(liabilityPurchases))[0]).toMatchObject({ liabilityId: debts[0].id, receiptId: p.id });
    expect(sent).toHaveLength(1);
  });

  // Decision 7.2: an uncertain pay-later order is recorded anyway, as pay later (the owner can use "Remove from Outstanding" on the receipt).
  test('the model says Klarna, Jev says card at 0.6: recorded as pay later, no review state', async () => {
    const { p, debts } = await read('klarna', classifierFetch(method('card', 0.6), []));
    expect(debts.map((l) => l.provider)).toEqual(['klarna']);
    expect(p).toMatchObject({ paymentMethod: 'klarna', status: 'confirmed' });
  });

  test('another provider\'s pay-later at 0.9 (Billink): no debt (no provider), the method unknown', async () => {
    const { p, debts } = await read('card', classifierFetch(method('pay_later_30', 0.9), []));
    expect(debts).toEqual([]);
    expect(p).toMatchObject({ paymentMethod: 'unknown', transactionId: null });
  });

  test('agreement changes nothing', async () => {
    const { p, debts } = await read('ideal', classifierFetch(method('ideal', 0.95), []));
    expect(debts).toEqual([]);
    expect(p).toMatchObject({ paymentMethod: 'ideal', transactionId: null });
  });

  test.each([
    [0.8, 'card', false],
    [0.79, 'klarna', true],
    [0.5, 'klarna', true],
    [0.49, 'klarna', false],
  ] as const)('band edge %s: Jev card against the model\'s klarna → %s, review %s', (confidence, m, review) => {
    expect(decideMethod('klarna', { kind: 'choice', choice: 'card', confidence, probabilities: {} })).toEqual({ method: m, review });
  });

  test('a disagreement between two direct methods below 0.80 keeps the model\'s field without review', () => {
    expect(decideMethod('ideal', { kind: 'choice', choice: 'card', confidence: 0.7, probabilities: {} })).toEqual({ method: 'ideal', review: false });
  });

  test('the request holds the sender\'s domain and redacted text, never the model\'s field; logged as paymentMethod', async () => {
    const sent: any[] = [];
    const { db } = await read('card', classifierFetch(method('card', 0.9), sent));
    const [req] = sent;
    expect(req.state.mail.from).toBe('bol.com');
    expect(req.state.o0).toEqual({ merchant: 'bol.com', total: 103 });
    expect(req.state.mail.text.length).toBeLessThanOrEqual(1500);
    expect(JSON.stringify(req)).not.toMatch(/@|payment_method/);
    expect(Object.keys(req.questions.o0.options)).toEqual([...METHOD_OPTIONS]);
    expect((await db.select().from(llmCalls)).filter((c) => c.provider === 'typesafe').map((c) => [c.task, c.promptVersion])).toEqual([['paymentMethod', 'paymentMethod.jev@v1']]);
    expect(CLASSIFIER_TASKS).toContain('paymentMethod');
  });
});

describe('M3: without Jev', () => {
  const never = (async () => { throw new Error('Jev must not be called'); }) as unknown as typeof fetch;

  test('no key: the model\'s Klarna makes the debt, as today', async () => {
    mockKey = null;
    const { p, debts } = await read('klarna', never);
    expect(debts.map((l) => l.provider)).toEqual(['klarna']);
    expect(p).toMatchObject({ paymentMethod: 'klarna', transactionId: expect.any(Number) });
  });

  test('the mail check off (no consent): no call, the model\'s field', async () => {
    const { p, debts } = await read('card', never, { check: false });
    expect(debts).toEqual([]);
    expect(p).toMatchObject({ paymentMethod: 'card', transactionId: null });
  });

  test.each(['network', 401] as const)('Jev %s: the model\'s field, as today', async (failure) => {
    const f = failingClassifierFetch(failure === 'network' ? 'network' : 'auth');
    const { db, p, debts } = await read('klarna', f);
    expect(debts.map((l) => l.provider)).toEqual(['klarna']);
    expect(p).toMatchObject({ paymentMethod: 'klarna', transactionId: expect.any(Number) });
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });
});

// Decision 7.2: the ask band no longer asks. The order is recorded as pay later with the debt side's method, with no review state and
// no Inbox question; "Remove from Outstanding" on the receipt undoes it (payLaterReceipt.test.ts).
describe('M3: the ask band raises no question', () => {
  const questionsOf = async (db: Awaited<ReturnType<typeof read>>['db']) => (await db.select().from(alerts)).filter((a) => a.kind === 'payment_method_question');

  test.each([['klarna', 'card'], ['card', 'klarna']] as const)('the model says %s, Jev %s at 0.6: recorded as pay later, no question', async (said, jev) => {
    const { db, p, debts } = await read(said, classifierFetch(method(jev, 0.6), []));
    expect(await questionsOf(db)).toEqual([]);
    expect(debts.map((l) => l.provider)).toEqual(['klarna']);
    expect(p).toMatchObject({ paymentMethod: 'klarna', status: 'confirmed' });
    expect(await db.select().from(purchases)).toHaveLength(0);
  });

  test('a pay-later kind without a known provider (Billink at 0.6): recorded as paid, no question', async () => {
    const { db, p } = await read('card', classifierFetch(method('pay_later_30', 0.6), []));
    expect(p).toMatchObject({ status: 'confirmed', transactionId: null });
    expect(await questionsOf(db)).toEqual([]);
  });
});

test('on the recorded M3 set (live Jev answers, Task 9) the act band is at least 90 % right', async () => {
  const { set, question, answers } = areaById('paymentMethod');
  const r = await runEval(set, question, answers);
  expect(r.perBand.act.accuracy).toBeGreaterThanOrEqual(0.9);
});

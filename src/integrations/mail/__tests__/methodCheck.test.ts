import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount } from '@/data/repos/import';
import { insertMailAccount, upsertSender } from '@/data/repos/mail';
import { listLiabilities } from '@/data/repos/liabilities';
import { getSetting, setSetting } from '@/data/repos/settings';
import { alerts, llmCalls, purchases } from '@/data/schema';
import { answerQuestion } from '@/services/alerts/answers';
import { alertCopy } from '@/services/alerts/copy';
import { setTaskConfig } from '@/integrations/model';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { runEval, type EvalSet, type RecordedResponse } from '@/integrations/classifier/eval/run';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { readSender } from '../sync';
import { decideMethod } from '../methodCheck';
import { METHOD_OPTIONS, methodQuestion } from '../extractQuestions';
import type { MailHeader, MailMessage, MailProvider } from '../types';
import m3 from '../../../../tests/fixtures/jev/m3-payment-method.set.json';
import m3Answers from '../../../../tests/fixtures/jev/m3-payment-method.answers.json';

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
  const [p] = await db.select().from(purchases);
  const debts = await listLiabilities(db, NOW);
  return { db, p, debts };
}

describe('M3: the payment method', () => {
  test('the model says card, Jev says Klarna at 0.9: a Klarna debt', async () => {
    const sent: any[] = [];
    const { p, debts } = await read('card', classifierFetch(method('klarna', 0.9), sent));
    expect(debts.map((l) => l.provider)).toEqual(['klarna']);
    expect(p).toMatchObject({ paymentMethod: 'klarna', status: 'matched', liabilityId: debts[0].id });
    expect(sent).toHaveLength(1);
  });

  test('the model says Klarna, Jev says card at 0.6: the purchase goes to review, no debt', async () => {
    const { p, debts } = await read('klarna', classifierFetch(method('card', 0.6), []));
    expect(debts).toEqual([]);
    expect(p).toMatchObject({ paymentMethod: 'klarna', status: 'needs_review', liabilityId: null });
  });

  test('another provider\'s pay-later at 0.9 (Billink): review, no debt, the method unknown', async () => {
    const { p, debts } = await read('card', classifierFetch(method('pay_later_30', 0.9), []));
    expect(debts).toEqual([]);
    expect(p).toMatchObject({ paymentMethod: 'unknown', status: 'needs_review' });
  });

  test('agreement changes nothing', async () => {
    const { p, debts } = await read('ideal', classifierFetch(method('ideal', 0.95), []));
    expect(debts).toEqual([]);
    expect(p).toMatchObject({ paymentMethod: 'ideal', status: 'pending' });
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
    expect(p).toMatchObject({ paymentMethod: 'klarna', status: 'matched' });
  });

  test('the mail check off (no consent): no call, the model\'s field', async () => {
    const { p, debts } = await read('card', never, { check: false });
    expect(debts).toEqual([]);
    expect(p).toMatchObject({ paymentMethod: 'card', status: 'pending' });
  });

  test.each(['network', 401] as const)('Jev %s: the model\'s field, as today', async (failure) => {
    const f = failingClassifierFetch(failure === 'network' ? 'network' : 'auth');
    const { db, p, debts } = await read('klarna', f);
    expect(debts.map((l) => l.provider)).toEqual(['klarna']);
    expect(p).toMatchObject({ paymentMethod: 'klarna', status: 'matched' });
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });
});

// The ask band asks the owner in the Inbox (payment_method_question, once per purchase): "Pay later" makes the debt
// through the provider's liability path, "Paid now" sends the purchase back to waiting for its bank row, no debt.
describe('M3: the Inbox question', () => {
  const questionsOf = async (db: Awaited<ReturnType<typeof read>>['db']) => (await db.select().from(alerts)).filter((a) => a.kind === 'payment_method_question');

  test('the model says Klarna, Jev card at 0.6: review and a question naming the shop and amount', async () => {
    const { db, p } = await read('klarna', classifierFetch(method('card', 0.6), []));
    const [q] = await questionsOf(db);
    expect(q).toMatchObject({ dedupeKey: `payment_method_question:${p.id}`, severity: 'info', scheduledFor: null, acknowledgedAt: null });
    expect(JSON.parse(q.payloadJson)).toMatchObject({ purchaseId: p.id, shop: 'bol.com', cents: 10300, debt: 'klarna', direct: 'card' });
    expect(alertCopy('payment_method_question', JSON.parse(q.payloadJson), 'en')).toEqual({ title: 'How did you pay at bol.com (€103)?', body: 'Pay later adds it to Outstanding.', action: null });
  });

  test('"Pay later" makes the Klarna debt through the liability path', async () => {
    const { db, p } = await read('klarna', classifierFetch(method('card', 0.6), []));
    const [q] = await questionsOf(db);
    await answerQuestion(db, q.id, true, NOW);
    const debts = await listLiabilities(db, NOW);
    expect(debts.map((l) => l.provider)).toEqual(['klarna']);
    expect((await db.select().from(purchases))[0]).toMatchObject({ id: p.id, paymentMethod: 'klarna', status: 'matched', liabilityId: debts[0].id });
    expect((await questionsOf(db))[0].acknowledgedAt).not.toBeNull();
  });

  test('"Paid now": no debt, the purchase waits for its bank row with the direct method', async () => {
    const { db, p } = await read('card', classifierFetch(method('klarna', 0.6), []));
    const [q] = await questionsOf(db);
    expect(JSON.parse(q.payloadJson)).toMatchObject({ debt: 'klarna', direct: 'card' });
    await answerQuestion(db, q.id, false, NOW);
    expect(await listLiabilities(db, NOW)).toEqual([]);
    expect((await db.select().from(purchases))[0]).toMatchObject({ id: p.id, paymentMethod: 'card', status: 'pending', liabilityId: null });
  });

  test('a pay-later kind without a known provider (Billink at 0.6): review only, no question', async () => {
    const { db, p } = await read('card', classifierFetch(method('pay_later_30', 0.6), []));
    expect(p.status).toBe('needs_review');
    expect(await questionsOf(db)).toEqual([]);
  });

  test('act, agreement and no key raise no question', async () => {
    for (const [said, f] of [['card', classifierFetch(method('klarna', 0.9), [])], ['ideal', classifierFetch(method('ideal', 0.6), [])]] as const) {
      const { db } = await read(said, f);
      expect(await questionsOf(db)).toEqual([]);
    }
    mockKey = null;
    const { db } = await read('klarna', undefined);
    expect(await questionsOf(db)).toEqual([]);
  });
});

test('on the recorded M3 set the act band is at least 90 % right', async () => {
  // The recorded set also offers `none`; no recorded answer uses it, and the real question folds it into `unknown`.
  const r = await runEval(m3 as unknown as EvalSet, (_c, path) => methodQuestion(path), m3Answers as RecordedResponse);
  expect(r.perBand.act.accuracy).toBeGreaterThanOrEqual(0.9);
});

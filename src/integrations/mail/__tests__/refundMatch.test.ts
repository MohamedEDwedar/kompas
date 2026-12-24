import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertMailReceipt } from '@/data/repos/receipts';
import { getSetting, setSetting } from '@/data/repos/settings';
import { eq } from 'drizzle-orm';
import { alerts, llmCalls, receipts } from '@/data/schema';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import type { Extraction } from '../extract';
import { applyRefund } from '../match';
import { answerQuestion } from '@/services/alerts/answers';
import { alertCopy } from '@/services/alerts/copy';

// M4 (Jev everywhere, spec §3): a refund mail without an order number. Today's rule (same shop, same amount, 60
// days) stays the fast path; when it finds nothing, Jev chooses among the order receipts of the last 60 days
// (≥ 0.80 applied; below, nothing). The refund arithmetic is unchanged. Mail check on (consent) and a key only.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : 'sk') }));
beforeEach(() => { mockKey = 'ts-key'; });

const NOW = new Date('2026-09-20T10:00:00Z');
const refund = (o: Partial<Extraction> = {}): Extraction => ({ kind: 'refund', merchant: 'Zalando', order_id: null, purchased_at: '2026-09-18', total_cents: 3000, currency: 'EUR', payment_method: 'unknown', items: [{ name: 'Sneakers maat 42', qty: 1, line_total_cents: 3000 }], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 0.9, ...o });

async function setup(opts: { check?: boolean } = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  if (opts.check !== false) await setSetting(db, 'mailTriage', true);
  const purchase = async (o: { orderId?: string; merchant?: string; totalCents?: number; purchasedAt?: string; items?: { name: string; qty: number; lineTotalCents: number }[] }) => (await insertMailReceipt(db, {
    merchant: 'Zalando', orderId: null, purchasedAt: '2026-09-03', totalCents: 8995, paymentMethod: 'ideal', messageRef: 'gmail_api:1:m1', rawJson: '{}', items: [{ name: 'Sneakers maat 42', qty: 1, lineTotalCents: 8995 }], ...o,
  }, NOW))!.id;
  const zalando = await purchase({});
  const bol = await purchase({ merchant: 'bol.com', totalCents: 2499, purchasedAt: '2026-09-10', items: [{ name: 'Boek', qty: 1, lineTotalCents: 2499 }] });
  const get = async (id: number) => (await db.select().from(receipts).where(eq(receipts.id, id)))[0];
  return { db, zalando, bol, purchase, get };
}
const pickPurchase = (id: number | 'none', confidence: number): Pick => (qid) => (qid === 'refund' ? { choice: id === 'none' ? 'none' : `p${id}`, confidence } : undefined);

test('a partial refund without an order number is matched by Choice: the pending purchase counts less', async () => {
  const { db, zalando, get } = await setup();
  const sent: any[] = [];
  await applyRefund(db, refund(), NOW, { classifierFetch: classifierFetch(pickPurchase(zalando, 0.9), sent) });
  expect(await get(zalando)).toMatchObject({ refundedAt: null, totalCents: 5995 });
  expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['refund_received']);
  // The state is the refund; the options are the live purchases (shop, date, total, items) and `none`.
  expect(sent[0].state).toEqual({ refund: { merchant: 'Zalando', total: 30, date: '2026-09-18', items: ['Sneakers maat 42'] } });
  expect(sent[0].questions.refund.options[`p${zalando}`]).toEqual({ facts: { merchant: 'Zalando', date: '2026-09-03', total: 89.95, items: ['Sneakers maat 42'] } });
  expect(Object.keys(sent[0].questions.refund.options).pop()).toBe('none');
  expect((await db.select().from(llmCalls)).map((c) => [c.task, c.promptVersion])).toEqual([['refundMatch', 'refundMatch.jev@v1']]);
  expect(CLASSIFIER_TASKS).toContain('refundMatch');
});

test.each([
  [0.8, 5995],
  [0.79, 8995],
  [0.5, 8995],
  [0.49, 8995],
] as const)('band edge %s: the purchase counts %s', async (confidence, left) => {
  const { db, zalando, get } = await setup();
  await applyRefund(db, refund(), NOW, { classifierFetch: classifierFetch(pickPurchase(zalando, confidence), []) });
  expect((await get(zalando)).totalCents).toBe(left);
});

test('`none` at any confidence changes nothing', async () => {
  const { db, zalando, get } = await setup();
  await applyRefund(db, refund(), NOW, { classifierFetch: classifierFetch(pickPurchase('none', 0.95), []) });
  expect((await get(zalando)).totalCents).toBe(8995);
  expect(await db.select().from(alerts)).toEqual([]);
});

test('today\'s rule (same shop and amount) stays the fast path: no Jev call', async () => {
  const { db, bol, get } = await setup();
  const sent: any[] = [];
  await applyRefund(db, refund({ merchant: 'bol.com', total_cents: 2499 }), NOW, { classifierFetch: classifierFetch(pickPurchase('none', 0.95), sent) });
  expect(sent).toEqual([]);
  expect((await get(bol)).refundedAt).toBe('2026-09-18');
});

test('only purchases of the last 60 days before the refund are offered', async () => {
  const { db, purchase } = await setup();
  const old = await purchase({ purchasedAt: '2026-07-01' });
  const sent: any[] = [];
  await applyRefund(db, refund(), NOW, { classifierFetch: classifierFetch(pickPurchase('none', 0.9), sent) });
  expect(Object.keys(sent[0].questions.refund.options)).not.toContain(`p${old}`);
  expect(Object.keys(sent[0].questions.refund.options)).toHaveLength(3);
});

// The ask band asks the owner in the Inbox (refund_match_question, once per refund and purchase) before the refund is
// settled: Yes settles it as the act band does; No is kept and that purchase is never offered for this refund again.
describe('M4: the Inbox question', () => {
  const questionsOf = async (db: Awaited<ReturnType<typeof setup>>['db']) => (await db.select().from(alerts)).filter((a) => a.kind === 'refund_match_question');

  test('0.6: nothing settled yet; a question names the amount, the shop and the purchase day', async () => {
    const { db, zalando, get } = await setup();
    await applyRefund(db, refund(), NOW, { classifierFetch: classifierFetch(pickPurchase(zalando, 0.6), []) });
    expect((await get(zalando)).totalCents).toBe(8995);
    expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['refund_match_question']);
    const [q] = await questionsOf(db);
    expect(JSON.parse(q.payloadJson)).toMatchObject({ receiptId: zalando, shop: 'Zalando', purchasedAt: '2026-09-03', cents: 3000, day: '2026-09-18' });
    expect(alertCopy('refund_match_question', JSON.parse(q.payloadJson), 'en')).toEqual({ title: 'Does this refund of €30 belong to Zalando on 3 Sep?', body: 'If so, it is offset against that receipt.', action: null });
  });

  test('Yes settles the refund as the act band does', async () => {
    const { db, zalando, get } = await setup();
    await applyRefund(db, refund(), NOW, { classifierFetch: classifierFetch(pickPurchase(zalando, 0.6), []) });
    const [q] = await questionsOf(db);
    await answerQuestion(db, q.id, true, NOW);
    expect(await get(zalando)).toMatchObject({ refundedAt: null, totalCents: 5995 });
    expect((await db.select().from(alerts)).map((a) => [a.kind, a.acknowledgedAt != null])).toEqual([['refund_match_question', true], ['refund_received', false]]);
  });

  test('No changes nothing, and the same refund never asks about that purchase again', async () => {
    const { db, zalando, get } = await setup();
    await applyRefund(db, refund(), NOW, { classifierFetch: classifierFetch(pickPurchase(zalando, 0.6), []) });
    const [q] = await questionsOf(db);
    await answerQuestion(db, q.id, false, NOW);
    expect((await get(zalando)).totalCents).toBe(8995);
    const sent: any[] = [];
    await applyRefund(db, refund(), NOW, { classifierFetch: classifierFetch(pickPurchase(zalando, 0.95), sent) });
    expect((await get(zalando)).totalCents).toBe(8995);
    expect(Object.keys(sent[0].questions.refund.options)).not.toContain(`p${zalando}`);
    expect(await questionsOf(db)).toHaveLength(1);
  });
});

describe('without Jev: today\'s behaviour', () => {
  const never = (async () => { throw new Error('Jev must not be called'); }) as unknown as typeof fetch;
  test('no key: nothing matches the partial refund, nothing is sent', async () => {
    mockKey = null;
    const { db, zalando, get } = await setup();
    await applyRefund(db, refund(), NOW, { classifierFetch: never });
    expect((await get(zalando)).totalCents).toBe(8995);
    expect(await db.select().from(llmCalls)).toEqual([]);
  });

  test('mail check off: no call', async () => {
    const { db, zalando, get } = await setup({ check: false });
    await applyRefund(db, refund(), NOW, { classifierFetch: never });
    expect((await get(zalando)).totalCents).toBe(8995);
  });

  test.each(['network', 401] as const)('Jev %s: nothing matches, as today', async (failure) => {
    const { db, zalando, get } = await setup();
    const f = failingClassifierFetch(failure === 'network' ? 'network' : 'auth');
    await applyRefund(db, refund(), NOW, { classifierFetch: f });
    expect((await get(zalando)).totalCents).toBe(8995);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });
});

// C10 Task 7: an order number only names an order of the same shop, and a placeholder names none.
test.each([
  ['another shop with the same number', 'Coolblue', 'A-123', 'A-123'],
  ['a placeholder number', 'Zalando', '[num]', '[num]'],
])('a refund does not strike %s', async (_name, shop, stored, named) => {
  const { db, purchase, get } = await setup({ check: false });
  const id = await purchase({ merchant: shop, orderId: stored, purchasedAt: '2026-09-10', totalCents: 9900, items: [] });
  await applyRefund(db, refund({ refund_of_order_id: named }), NOW);
  expect(await get(id)).toMatchObject({ totalCents: 9900, refundedAt: null });
});

test('a refund naming a stored order of its shop still strikes it', async () => {
  const { db, purchase, get } = await setup({ check: false });
  const id = await purchase({ orderId: 'A-123', purchasedAt: '2026-09-10', totalCents: 3000, items: [] });
  await applyRefund(db, refund({ refund_of_order_id: ' a-123 ' }), NOW);
  expect((await get(id)).refundedAt).toBe('2026-09-18');
});

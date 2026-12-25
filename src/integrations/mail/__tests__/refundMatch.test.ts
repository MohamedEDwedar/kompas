import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { insertMailReceipt, linkReceipt } from '@/data/repos/receipts';
import { applyMailPurchase } from '@/integrations/liabilities/bnplCommon';
import { getSetting, setSetting } from '@/data/repos/settings';
import { eq } from 'drizzle-orm';
import { alerts, liabilities, liabilityPurchases, llmCalls, receipts } from '@/data/schema';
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
  const purchase = async (o: { orderId?: string; merchant?: string; totalCents?: number; purchasedAt?: string; paymentMethod?: string; items?: { name: string; qty: number; lineTotalCents: number }[] }) => (await insertMailReceipt(db, {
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

  // Typed at 9:00, the refund mail came at 12:00: the balance the owner read did not have it yet.
  test('Yes to a refund that came later on the day a balance was typed: the balance falls, once', async () => {
    const { db, zalando } = await setup();
    await applyMailPurchase(db, { id: 'klarna', displayName: 'Klarna' }, zalando, { ...refund(), kind: 'purchase', payment_method: 'klarna', purchased_at: '2026-09-03', total_cents: 8995 }, NOW);
    const [{ id }] = await db.select().from(liabilities);
    await db.update(liabilities).set({ currentBalanceCents: 20000, balanceSource: 'owner' });
    await setSetting(db, `liability.${id}.typed`, { at: '2026-09-18T09:00:00.000Z', refunds: [] });
    const balance = async () => (await db.select().from(liabilities))[0].currentBalanceCents;
    const mail = { ref: 'gmail:m9', receivedAt: '2026-09-18T12:00:00.000Z' };
    await applyRefund(db, refund(), NOW, { classifierFetch: classifierFetch(pickPurchase(zalando, 0.6), []), mail });
    const [q] = await questionsOf(db);
    await answerQuestion(db, q.id, true, NOW);
    expect(await balance()).toBe(17000);
    // After "Reset mail" the same mail finds its order at once.
    await db.delete(alerts);
    await applyRefund(db, refund(), NOW, { classifierFetch: classifierFetch(pickPurchase(zalando, 0.9), []), mail });
    expect(await balance()).toBe(17000);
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

// The order number does the work, the shop only settles doubt. A partial refund (30) of a 99 order not on the bank lowers it to 69.
async function orders(list: [merchant: string, orderId: string][]) {
  const t = await setup({ check: false });
  const ids: number[] = [];
  for (const [merchant, orderId] of list) ids.push(await t.purchase({ merchant, orderId, purchasedAt: '2026-09-10', totalCents: 9900, items: [] }));
  const totals = async () => Promise.all(ids.map(async (id) => (await t.get(id)).totalCents));
  return { ...t, ids, totals };
}

test.each([
  ['Zalando SE', 'Zalando', 'A-123'],
  ['IKEA Nederland', 'IKEA', 'A-123'],
  ['Media Markt', 'MediaMarkt', 'A-123'],
  ['unknown', 'Zalando', '1027443188'],
  ['Some Fulfilment Partner', 'Zalando', '1027443188'],
])('a refund from %s strikes the only order with its number, at %s', async (from, shop, number) => {
  const t = await orders([[shop, number]]);
  await applyRefund(t.db, refund({ merchant: from, refund_of_order_id: number }), NOW);
  expect(await t.totals()).toEqual([6900]);
  expect((await t.db.select().from(alerts)).map((a) => a.kind)).toEqual(['refund_received']);
});

test.each(['Zalando SE', 'Media Markt'])('a short number still matches under the differently written name %s', async (from) => {
  const t = await orders([[from === 'Media Markt' ? 'MediaMarkt' : 'Zalando', '87']]);
  await applyRefund(t.db, refund({ merchant: from, refund_of_order_id: '87' }), NOW);
  expect(await t.totals()).toEqual([6900]);
});

test.each([
  ['a filler merchant and two orders with the number', 'unknown', [['Zalando', '1027443188'], ['Coolblue', '1027443188']], '1027443188'],
  ['a short number at another shop', 'Coolblue', [['Zalando', 'A-12']], 'A-12'],
  ['a placeholder number', 'Some Partner', [['Zalando', '[num]']], '[num]'],
  ['two similarly named shops with the number', 'Media', [['Media Markt', '1027443188'], ['Media World', '1027443188']], '1027443188'],
] as [string, string, [string, string][], string][])('a refund strikes nothing: %s', async (_name, from, list, number) => {
  const t = await orders(list);
  await applyRefund(t.db, refund({ merchant: from, refund_of_order_id: number }), NOW);
  expect(await t.totals()).toEqual(list.map(() => 9900));
  expect(await t.db.select().from(alerts)).toHaveLength(0);
});

test('of two orders with the number the one at the named shop is struck', async () => {
  const t = await orders([['Coolblue', '1027443188'], ['Zalando', '1027443188']]);
  await applyRefund(t.db, refund({ merchant: 'Zalando SE', refund_of_order_id: '1027443188' }), NOW);
  expect(await t.totals()).toEqual([9900, 6900]);
});

test('a second mail about a fully refunded order does not strike another shop with the same number', async () => {
  const t = await orders([['Coolblue', '1027443188'], ['Zalando', '1027443188']]);
  const full = refund({ refund_of_order_id: '1027443188', total_cents: 9900 });
  await applyRefund(t.db, full, NOW);
  await applyRefund(t.db, { ...full, purchased_at: '2026-09-19' }, NOW);
  expect((await t.db.select().from(receipts).where(eq(receipts.id, t.ids[0])))[0].refundedAt).toBeNull();
});

test('a differently named refund lowers the pay-later debt and raises the alert', async () => {
  const t = await orders([['Zalando', '1027443188']]);
  await upsertAccount(t.db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await applyMailPurchase(t.db, { id: 'klarna', displayName: 'Klarna' }, t.ids[0], { ...refund(), kind: 'purchase', total_cents: 9900, payment_method: 'klarna' }, NOW);
  await applyRefund(t.db, refund({ merchant: 'unknown', refund_of_order_id: '1027443188' }), NOW);
  expect((await t.db.select().from(liabilityPurchases))[0].amountCents).toBe(6900);
  expect((await t.db.select().from(alerts)).map((a) => a.kind)).toContain('refund_received');
});

// The same mail read again (a failed later step, the retry of broken mails).
const MAIL = { ref: 'gmail_api:1:r1', receivedAt: '2026-09-18T08:00:00Z' };
const LATER = new Date('2026-09-23T10:00:00Z');

test('a refund mail without a date read again on another day lowers the order once', async () => {
  const t = await orders([['Zalando', '1027443188']]);
  const e = refund({ purchased_at: null, refund_of_order_id: '1027443188' });
  await applyRefund(t.db, e, NOW, { mail: MAIL });
  await applyRefund(t.db, e, LATER, { mail: MAIL });
  expect(await t.totals()).toEqual([6900]);
});

test('a full refund without a number read again strikes no second order of that shop and amount', async () => {
  const t = await orders([['Zalando', ''], ['Zalando', '']].map(([m], i) => [m, `ORDER-${i + 1}`]) as [string, string][]);
  const e = refund({ total_cents: 9900 });
  await applyRefund(t.db, e, NOW, { mail: MAIL });
  await applyRefund(t.db, e, LATER, { mail: MAIL });
  expect((await t.db.select().from(receipts)).filter((r) => r.refundedAt != null)).toHaveLength(1);
  // Another mail about another such order still counts.
  await applyRefund(t.db, e, LATER, { mail: { ...MAIL, ref: 'gmail_api:1:r2' } });
  expect((await t.db.select().from(receipts)).filter((r) => r.refundedAt != null)).toHaveLength(2);
});

// C10 final review: a shop sends "refund on its way" and "refund paid": one refund, two mails, two days.
test.each([
  ['2026-09-22', 6900], // four days later: the same refund
  ['2026-10-02', 6900], // 14 days
  ['2026-10-03', 3900], // 15 days: another one
])('a second notice of a partial refund on %s leaves %s', async (day, left) => {
  const t = await orders([['Zalando', '1027443188']]);
  const e = refund({ refund_of_order_id: '1027443188' });
  await applyRefund(t.db, e, NOW, { mail: MAIL });
  await applyRefund(t.db, { ...e, purchased_at: day }, LATER, { mail: { ref: 'gmail_api:1:r2', receivedAt: `${day}T08:00:00Z` } });
  expect(await t.totals()).toEqual([left]);
});

test('a second partial refund of another amount within 14 days counts', async () => {
  const t = await orders([['Zalando', '1027443188']]);
  await applyRefund(t.db, refund({ refund_of_order_id: '1027443188' }), NOW, { mail: MAIL });
  await applyRefund(t.db, refund({ refund_of_order_id: '1027443188', total_cents: 1000, purchased_at: '2026-09-20' }), NOW, { mail: { ref: 'gmail_api:1:r2', receivedAt: '2026-09-20T08:00:00Z' } });
  expect(await t.totals()).toEqual([5900]);
});

test('the second notice of a refund without a number does not ask about the same receipt', async () => {
  const { db, zalando, get } = await setup();
  const f = (confidence: number) => ({ classifierFetch: classifierFetch(pickPurchase(zalando, confidence), []) });
  await applyRefund(db, refund(), NOW, f(0.9));
  await applyRefund(db, refund({ purchased_at: '2026-09-21' }), LATER, f(0.6));
  expect((await get(zalando)).totalCents).toBe(5995);
  expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['refund_received']);
});

test('a refund without a number is never of an order placed after its day', async () => {
  const { db, purchase, get } = await setup({ check: false });
  const later = await purchase({ totalCents: 3000, purchasedAt: '2026-09-19' });
  expect(await applyRefund(db, refund(), NOW)).toBe('missing');
  expect((await get(later)).refundedAt).toBeNull();
  const sameDay = await purchase({ totalCents: 3000, purchasedAt: '2026-09-18' });
  expect(await applyRefund(db, refund(), NOW)).toBe('changed');
  expect([(await get(later)).refundedAt, (await get(sameDay)).refundedAt]).toEqual([null, '2026-09-18']);
});

// Two orders of one shop and one amount, and a refund that names no number: each case with both orders stored first.
describe('a refund without a number and two equal orders', () => {
  type Order = { orderId: string; paymentMethod?: string; purchasedAt?: string; items?: { name: string; qty: number; lineTotalCents: number }[] };
  const line = (name: string) => [{ name, qty: 1, lineTotalCents: 3000 }];
  async function struck(meant: Order, other: Order, e: Partial<Extraction>, before?: (db: Awaited<ReturnType<typeof setup>>['db'], ids: { meant: number; other: number }) => Promise<unknown>) {
    const out: string[] = [];
    for (const meantFirst of [true, false]) {
      const { db, purchase, get } = await setup({ check: false });
      const add = (o: Order) => purchase({ totalCents: 3000, purchasedAt: '2026-09-10', items: [], ...o });
      const a = await add(meantFirst ? meant : other), b = await add(meantFirst ? other : meant);
      const ids = meantFirst ? { meant: a, other: b } : { meant: b, other: a };
      await before?.(db, ids);
      await applyRefund(db, refund({ items: [], ...e }), NOW);
      out.push([(await get(ids.meant)).refundedAt, (await get(ids.other)).refundedAt].join());
    }
    return out;
  }
  const RIGHT = ['2026-09-18,', '2026-09-18,'];
  test('the one paid as the refund says', async () => {
    expect(await struck({ orderId: 'A-1001', paymentMethod: 'klarna' }, { orderId: 'B-1002', purchasedAt: '2026-09-12' }, { payment_method: 'klarna' })).toEqual(RIGHT);
  });
  test('else the one with the refunded item', async () => {
    expect(await struck({ orderId: 'A-1001', items: line('Boek') }, { orderId: 'B-1002', purchasedAt: '2026-09-12', items: line('Pen') }, { items: [{ name: 'boek ', qty: 1, line_total_cents: 3000 }] })).toEqual(RIGHT);
  });
  test('else the one that was charged, not the one still waiting for its debit', async () => {
    expect(await struck({ orderId: 'A-1001' }, { orderId: 'B-1002', purchasedAt: '2026-09-12' }, {}, async (db, ids) => {
      const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
      const { inserted: [tx] } = await insertTransactions(db, [{ accountId, bookingDate: '2026-09-10', amountCents: -3000, currency: 'EUR', descriptionRaw: 'Zalando', merchantKey: 'name:ZALANDO', source: 'camt', dedupeHash: 'z', needsReview: 0, createdAt: 't' }]);
      await linkReceipt(db, ids.meant, tx, 1);
    })).toEqual(RIGHT);
  });
  test('else the latest', async () => {
    expect(await struck({ orderId: 'B-1002', purchasedAt: '2026-09-12' }, { orderId: 'A-1001' }, {})).toEqual(RIGHT);
  });
});

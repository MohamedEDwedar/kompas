import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { explainFigures, moneyTotals } from '@/data/repos/money';
import { insertMailReceipt, linkReceipt } from '@/data/repos/receipts';
import { setSetting } from '@/data/repos/settings';
import { categories, merchantRules, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import type { Extraction } from '@/integrations/mail/extract';
import { applyRefund } from '@/integrations/mail/match';
import { postProcessNew } from '../../postProcess';
import { fileRefunds } from '../fileRefunds';

// T12b-a: a mail says which order a refund is about, and that order has its debit. The money that comes back is then filed under what was bought, not under Refund, so that
// the category and its budget say what was really spent. Payday the 24th: the period is 24 August to 23 September.
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => null }));
const NOW = new Date('2026-09-20T10:00:00Z');
const mail = (cents: number, o: Partial<Extraction> = {}): Extraction => ({ kind: 'refund', merchant: 'Zalando', order_id: null, purchased_at: '2026-09-18', total_cents: cents, currency: 'EUR', payment_method: 'unknown', items: [], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 0.9, ...o });

async function shop() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const accountId = await upsertAccount(db, { iban: 'NL00TEST0000000001', provider: 'camt', currency: 'EUR' });
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const keyOf = Object.fromEntries(Object.entries(cat).map(([k, id]) => [id, k]));
  let n = 0;
  const row = async (bookingDate: string, amountCents: number, category: string, o: Partial<typeof transactions.$inferInsert> = {}) => (await insertTransactions(db, [{
    accountId, bookingDate, amountCents, currency: 'EUR', descriptionRaw: 'x', displayName: 'Zalando', counterpartyName: 'Zalando', merchantKey: 'name:ZALANDO', categoryId: cat[category], categorySource: 'llm', source: 'camt', dedupeHash: `h${++n}`, needsReview: 0, createdAt: 't', ...o,
  }])).inserted[0];
  /** An order of a mail and its debit. */
  const order = async (cents: number, day: string, o: { category?: string; merchant?: string; linked?: boolean; orderId?: string; source?: null } = {}) => {
    const debit = await row(day, -cents, o.category ?? 'kleding', { displayName: o.merchant ?? 'Zalando', counterpartyName: o.merchant ?? 'Zalando', merchantKey: `name:${(o.merchant ?? 'Zalando').toUpperCase()}`, ...(o.source === null && { categorySource: null }) });
    const receipt = (await insertMailReceipt(db, { merchant: o.merchant ?? 'Zalando', orderId: o.orderId ?? null, purchasedAt: day, totalCents: cents, paymentMethod: 'ideal', messageRef: `m${n}`, rawJson: '{}', items: [] }, NOW))!.id;
    if (o.linked !== false) await linkReceipt(db, receipt, debit, 1);
    return { debit, receipt };
  };
  /** The money that came back, from another account of the shop, as a model files it. */
  const credit = (cents: number, day: string, o: Partial<typeof transactions.$inferInsert> = {}) => row(day, cents, 'terugbetaling', { merchantKey: 'iban:NL00TEST0000000022', displayName: 'Zalando Payments GmbH', counterpartyName: 'Zalando Payments GmbH', ...o });
  const category = async (id: number) => keyOf[(await db.select({ c: transactions.categoryId }).from(transactions).where(eq(transactions.id, id)))[0].c!];
  return { db, cat, row, order, credit, category };
}

test('the money that came back is filed as the order was, once', async () => {
  const s = await shop();
  await s.order(8995, '2026-09-03');
  const back = await s.credit(8995, '2026-09-21');
  await applyRefund(s.db, mail(8995), NOW);
  expect(await fileRefunds(s.db)).toBe(1);
  expect(await s.category(back)).toBe('kleding');
  expect(await fileRefunds(s.db)).toBe(0);
});

test('a part of an order that the mail names by its number', async () => {
  const s = await shop();
  await s.order(8995, '2026-09-03', { orderId: '10101010' });
  const back = await s.credit(3000, '2026-09-21');
  await applyRefund(s.db, mail(3000, { refund_of_order_id: '10101010' }), NOW);
  expect(await fileRefunds(s.db)).toBe(1);
  expect(await s.category(back)).toBe('kleding');
});

test('Money: what goes out and what is kept stay the same; Clothing has what was really spent, and Refund is gone', async () => {
  const s = await shop();
  await s.order(8995, '2026-09-03');
  await s.row('2026-09-05', -2000, 'kleding');
  await s.credit(8995, '2026-09-21');
  await applyRefund(s.db, mail(8995), NOW);
  const p = resolvePeriod(THIS_PERIOD, { payday: 24, today: '2026-09-22', firstBooking: '2026-08-24' });
  const read = async () => ({ out: (await moneyTotals(s.db, p)).now.outCents, kept: (await moneyTotals(s.db, p)).now.keptCents, parts: Object.fromEntries((await explainFigures(s.db, p)).parts.map((x) => [x.key, x.cents])) });
  const before = await read();
  await fileRefunds(s.db);
  const after = await read();
  expect([after.out, after.kept]).toEqual([before.out, before.kept]);
  expect([before.parts, after.parts]).toEqual([{ kleding: 10995, terugbetaling: -8995 }, { kleding: 2000 }]);
});

test.each<[name: string, make: (s: Awaited<ReturnType<typeof shop>>) => Promise<number>]>([
  ['the owner filed it under Refund', async (s) => { await s.order(8995, '2026-09-03'); return s.credit(8995, '2026-09-21', { categorySource: 'manual' }); }],
  ['another amount', async (s) => { await s.order(8995, '2026-09-03'); return s.credit(8000, '2026-09-21'); }],
  ['another shop', async (s) => { await s.order(8995, '2026-09-03'); return s.credit(8995, '2026-09-21', { displayName: 'Bakkerij Bloem', counterpartyName: 'Bakkerij Bloem' }); }],
  ['long after the mail', async (s) => { await s.order(8995, '2026-09-03'); return s.credit(8995, '2026-11-15'); }],
  ['from before the order', async (s) => { await s.order(8995, '2026-09-03'); return s.credit(8995, '2026-09-02'); }],
  ['no debit is tied to the order', async (s) => { await s.order(8995, '2026-09-03', { linked: false }); return s.credit(8995, '2026-09-21'); }],
  ['the order was a fixed cost', async (s) => { await s.order(8995, '2026-09-03', { category: 'verzekeringen' }); return s.credit(8995, '2026-09-21'); }],
  ['nobody has sorted the order yet (M-4)', async (s) => { await s.order(8995, '2026-09-03', { category: 'overig', source: null }); return s.credit(8995, '2026-09-21'); }],
  ['the owner files this payer under Refund (M-5)', async (s) => {
    await s.order(8995, '2026-09-03');
    await s.db.insert(merchantRules).values({ merchantKey: 'iban:NL00TEST0000000022', displayName: 'Zalando Payments GmbH', categoryId: s.cat.terugbetaling, confidence: 1, source: 'manual', createdAt: 't', updatedAt: 't' });
    return s.credit(8995, '2026-09-21', { categorySource: 'rule' });
  }],
])('it stays under Refund: %s', async (_name, make) => {
  const s = await shop();
  const back = await make(s);
  await applyRefund(s.db, mail(8995), NOW);
  expect(await fileRefunds(s.db)).toBe(0);
  expect(await s.category(back)).toBe('terugbetaling');
});

test('an order that is sorted later takes its refund along then (M-4)', async () => {
  const s = await shop();
  const { debit } = await s.order(8995, '2026-09-03', { category: 'overig', source: null });
  const back = await s.credit(8995, '2026-09-21');
  await applyRefund(s.db, mail(8995), NOW);
  await fileRefunds(s.db);
  await s.db.update(transactions).set({ categoryId: s.cat.kleding, categorySource: 'manual' }).where(eq(transactions.id, debit));
  expect(await fileRefunds(s.db)).toBe(1);
  expect(await s.category(back)).toBe('kleding');
});

test('through a payment service, which names no shop', async () => {
  const s = await shop();
  await s.order(8995, '2026-09-03');
  const back = await s.credit(8995, '2026-09-19', { displayName: 'Adyen N.V.', counterpartyName: 'Adyen N.V.' }); // the mail came a day after the money
  await applyRefund(s.db, mail(8995), NOW);
  await fileRefunds(s.db);
  expect(await s.category(back)).toBe('kleding');
});

test('two refunds of one amount: each credit is used once, the nearest to its mail first', async () => {
  const s = await shop();
  await s.order(5000, '2026-09-01', { orderId: '10101010' });
  await s.order(5000, '2026-09-02', { orderId: '20202020', category: 'elektronica' });
  const first = await s.credit(5000, '2026-09-10'), second = await s.credit(5000, '2026-09-19');
  await applyRefund(s.db, mail(5000, { refund_of_order_id: '10101010', purchased_at: '2026-09-09' }), new Date('2026-09-09T10:00:00Z'));
  await applyRefund(s.db, mail(5000, { refund_of_order_id: '20202020', purchased_at: '2026-09-18' }), new Date('2026-09-18T10:00:00Z'));
  expect(await fileRefunds(s.db)).toBe(2);
  expect([await s.category(first), await s.category(second)]).toEqual(['kleding', 'elektronica']);
});

test('the sync does it, also when the mail comes after the money and there is no new row', async () => {
  const s = await shop();
  await s.order(8995, '2026-09-03');
  const back = await s.credit(8995, '2026-09-19');
  await applyRefund(s.db, mail(8995), NOW);
  expect((await postProcessNew(s.db, [])).ruled).toBe(1);
  expect(await s.category(back)).toBe('kleding');
});

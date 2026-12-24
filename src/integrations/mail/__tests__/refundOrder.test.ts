import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { deleteMailAccount, deleteMailboxMessages, insertMailAccount, listMailAccounts, upsertSender } from '@/data/repos/mail';
import { raiseAlert } from '@/data/repos/alerts';
import { listLiabilities } from '@/data/repos/liabilities';
import { accounts, alerts, liabilityPurchases, mailMessages, mailSenders, receipts, transactions } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { shopTotals } from '@/services/stores/shopTotals';
import { resolvePeriod } from '@/engine/period';
import { resetArea } from '@/services/reset';
import { runMailStep, syncMail } from '../sync';
import { MailAuthError, type MailMessage, type MailProvider } from '../types';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));

// C10 final review: a mailbox lists its newest mail first, so a refund is read before the order it is about.
const NOW = new Date('2026-11-20T10:00:00Z');
const SHOP = 'noreply@shop.nl';
const tokenFor = async () => 'tok';

const mail = (id: string, subject: string, receivedAt: string, more: Partial<MailMessage> = {}): MailMessage => ({ id, from: SHOP, subject, receivedAt, text: id, html: null, attachments: [], ...more });
const extraction = (o: object) => ({ kind: 'purchase', merchant: 'Shop', order_id: '70012345', purchased_at: '2026-11-01', total_cents: 10000, currency: 'EUR', payment_method: 'ideal', items: [], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 0.95, ...o });
const ORDER = mail('order', 'Orderbevestiging', '2026-11-01T09:00:00Z');
const REFUND = mail('refund', 'Terugbetaling van je order', '2026-11-10T09:00:00Z');
const refund = (o: object = {}) => extraction({ kind: 'refund', order_id: null, refund_of_order_id: '70012345', purchased_at: '2026-11-10', payment_method: 'unknown', ...o });

/** A mailbox that lists as given (newest first) and a model that answers each mail by its text (its id). */
function mailbox(mails: MailMessage[], says: Record<string, unknown>, broken: Record<string, Error> = {}) {
  const provider: MailProvider = {
    id: 'gmail_api', profile: async () => ({ address: 'a@b.nl' }),
    listHeaders: async (_t, { skip, ...q }) => {
      if (q.subjectKeywords) return [];
      const known = skip ? await skip(mails.map((m) => m.id)) : new Set<string>();
      return mails.filter((m) => !known.has(m.id)).map(({ id, from, subject, receivedAt }) => ({ id, from, subject, receivedAt }));
    },
    getMessage: async (_t, id) => { if (broken[id]) throw broken[id]; return mails.find((m) => m.id === id)!; },
  };
  const asked: string[] = [];
  const fetchImpl = (async (_u: string, init: { body: string }) => {
    const text = (JSON.parse(init.body).messages[1].content as string).split('\n')[5]; // after FROM, SUBJECT, RECEIVED, CLASS and an empty line
    asked.push(text);
    const r = says[text];
    if (r instanceof Error) throw r;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(r) } }] }) };
  }) as unknown as typeof fetch;
  return { provider, fetchImpl, tokenFor, asked };
}
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  await insertMailAccount(db, { provider: 'gmail_api', address: 'a@b.nl', display: 'a', status: 'connected', secretRef: 's', createdAt: 't' });
  await upsertSender(db, { addressPattern: SHOP, displayName: 'Shop', kindHint: 'purchase', status: 'active', seeded: 1 }, 't');
  const account = async () => (await listMailAccounts(db))[0];
  const read = async () => (await db.select().from(mailMessages)).map((m) => [m.messageId, m.classification, m.processedAt !== null]);
  return { db, account, read };
}

test('a refund and its order in one listing, newest first: the order is refunded', async () => {
  const { db, account, read } = await setup();
  await syncMail(db, await account(), NOW, mailbox([REFUND, ORDER], { order: extraction({}), refund: refund() }));
  expect(await db.select().from(receipts)).toEqual([expect.objectContaining({ totalCents: 10000, refundedAt: '2026-11-10' })]);
  expect((await db.select().from(alerts)).map((a) => a.kind)).toEqual(['refund_received']);
  expect(await read()).toEqual([['refund', 'refund', true], ['order', 'purchase', true]]);
});

test('the same for a pay-later order: nothing is owed any more', async () => {
  const { db, account } = await setup();
  const klarna = extraction({ payment_method: 'klarna', bnpl: { plan: 'pay_later_30', instalments: [] } });
  await syncMail(db, await account(), NOW, mailbox([REFUND, ORDER], { order: klarna, refund: refund() }));
  expect((await db.select().from(receipts))[0].refundedAt).toBe('2026-11-10');
  expect(await db.select().from(liabilityPurchases)).toEqual([]);
  expect((await listLiabilities(db, NOW)).map((l) => l.currentBalanceCents)).toEqual([0]);
});

test('refunds are applied oldest first', async () => {
  const { db, account } = await setup();
  const full = mail('refund2', 'Terugbetaling van je order', '2026-11-12T09:00:00Z');
  await syncMail(db, await account(), NOW, mailbox([full, REFUND, ORDER], { order: extraction({}), refund: refund({ total_cents: 3000 }), refund2: refund({ total_cents: 7000, purchased_at: '2026-11-12' }) }));
  expect((await db.select().from(receipts))[0]).toMatchObject({ totalCents: 7000, refundedAt: '2026-11-12' });
});

test('the run stops on an auth error: a refund whose order is known is applied, one whose order was not reached stays unread and finds it next time', async () => {
  const { db, account, read } = await setup();
  const broken = { order: new MailAuthError('gmail_api') };
  const says = { order: extraction({}), refund: refund() };
  await expect(syncMail(db, await account(), NOW, mailbox([REFUND, ORDER], says, broken))).rejects.toThrow(MailAuthError);
  expect(await read()).toEqual([['refund', null, false], ['order', null, false]]);
  await syncMail(db, await account(), NOW, mailbox([REFUND, ORDER], says));
  expect((await db.select().from(receipts))[0].refundedAt).toBe('2026-11-10');
  // Again, now with an order that is stored already: the refund does not wait for the rest of the mailbox.
  const s = await setup();
  await syncMail(s.db, await s.account(), NOW, mailbox([ORDER], says));
  const other = mail('other', 'Orderbevestiging', '2026-11-09T09:00:00Z');
  await expect(syncMail(s.db, await s.account(), NOW, mailbox([REFUND, other, ORDER], says, { other: new MailAuthError('gmail_api') }))).rejects.toThrow(MailAuthError);
  expect((await s.db.select().from(receipts))[0].refundedAt).toBe('2026-11-10');
  expect(await s.read()).toEqual([['order', 'purchase', true], ['refund', 'refund', true], ['other', null, false]]);
});

test('the model stops answering after the refund: the refund stays unread too', async () => {
  const { db, account, read } = await setup();
  await syncMail(db, await account(), NOW, mailbox([REFUND, ORDER], { order: new TypeError('Network request failed'), refund: refund() }));
  expect(await read()).toEqual([['refund', null, false], ['order', null, false]]);
  expect((await account()).lastSync).toBeNull();
});

test('a refund whose order is in no mail is noted once, as before', async () => {
  const { db, account, read } = await setup();
  const box = mailbox([REFUND], { refund: refund() });
  await syncMail(db, await account(), NOW, box);
  await syncMail(db, await account(), NOW, box);
  expect(await read()).toEqual([['refund', 'refund', true]]);
  expect(box.asked).toEqual(['refund']);
});

describe('a refund read again after the mailbox was reconnected', () => {
  // Two orders of the same shop and amount, and one full refund that names no number: read twice it would strike both.
  const TWO = [extraction({}), extraction({ order_id: '70012346', purchased_at: '2026-11-01' })];
  const says = { order: TWO, refund: refund({ refund_of_order_id: null }) };
  const refunded = async (db: Awaited<ReturnType<typeof setup>>['db']) => (await db.select().from(receipts)).filter((r) => r.refundedAt != null).length;

  test('it is known by the message, not by the mailbox row', async () => {
    const { db, account } = await setup();
    await syncMail(db, await account(), NOW, mailbox([REFUND, ORDER], says));
    expect(await refunded(db)).toBe(1);
    const old = await account();
    await deleteMailboxMessages(db, old.id);
    await deleteMailAccount(db, old.id);
    await insertMailAccount(db, { id: old.id + 7, provider: 'gmail_api', address: 'a@b.nl', display: 'a', status: 'connected', secretRef: 's', createdAt: 't' } as Parameters<typeof insertMailAccount>[1]);
    await syncMail(db, await account(), NOW, mailbox([REFUND, ORDER], says));
    expect(await refunded(db)).toBe(1);
  });

  test('a mark stored by an earlier version counts while the mailbox is the same', async () => {
    const { db, account } = await setup();
    await syncMail(db, await account(), NOW, mailbox([ORDER], says));
    const [first] = await db.select().from(receipts);
    await db.update(receipts).set({ refundedAt: '2026-11-10' }).where(eq(receipts.id, first.id));
    await raiseAlert(db, { kind: 'refund_received', dedupeKey: `refund_received:${first.id}:10000:2026-11-10`, severity: 'info', payload: { merchant: 'Shop', cents: 10000, purchasedAt: '2026-11-01', mail: `gmail_api:${(await account()).id}:refund|10000|` }, scheduleAt: null, route: null }, NOW);
    await syncMail(db, await account(), NOW, mailbox([REFUND, ORDER], says));
    expect(await refunded(db)).toBe(1);
  });
});

// The debit is in the app before the mailbox is connected: the refund is read in the same run as its order.
describe('a refund read in one run with its order, the debit on the bank already', () => {
  async function bank(rows: [day: string, cents: number, name?: string][]) {
    const t = await setup();
    const [a] = await t.db.insert(accounts).values({ provider: 'enablebanking', iban: 'NL00ABNA0000000001', name: 'Betaal', role: 'current', inBudget: 1, createdAt: 't' }).returning({ id: accounts.id });
    for (const [bookingDate, amountCents, name = 'Shop'] of rows) {
      await t.db.insert(transactions).values({ accountId: a.id, bookingDate, amountCents, currency: 'EUR', descriptionRaw: name, merchantKey: `name:${name.toUpperCase()}`, displayName: name, source: 'enablebanking', dedupeHash: `${bookingDate}${amountCents}`, createdAt: 't' });
    }
    /** What Shops shows for November, and what is owed. */
    const seen = async () => ({
      shops: (await shopTotals(t.db, resolvePeriod({ kind: 'range', from: '2026-11-01', to: '2026-11-30' }, { payday: 24, today: '2026-11-20', firstBooking: '2026-11-01' }), '2026-11-20')).map((r) => [r.name, r.cents]),
      owed: (await listLiabilities(t.db, NOW)).reduce((sum, l) => sum + l.currentBalanceCents, 0),
    });
    const links = async () => (await t.db.select().from(receipts)).map((r) => [r.totalCents, r.refundedAt, r.transactionId]);
    const struck = async () => (await t.db.select().from(transactions)).filter((x) => x.refundedAt).map((x) => [x.id, x.refundedAt]);
    return { ...t, seen, links, struck };
  }

  test('in full: the receipt meets its debit, the debit is struck, the shop cost nothing', async () => {
    const t = await bank([['2026-11-01', -10000], ['2026-11-12', 10000]]);
    await runMailStep(t.db, NOW, mailbox([REFUND, ORDER], { order: extraction({}), refund: refund() }));
    expect(await t.links()).toEqual([[10000, '2026-11-10', 1]]);
    expect(await t.struck()).toEqual([[1, '2026-11-10']]);
    expect(await t.seen()).toEqual({ shops: [], owed: 0 });
  });

  test('in part: the receipt keeps its total and its debit, and takes no other shop\'s debit of what is left', async () => {
    const t = await bank([['2026-11-01', -10000], ['2026-11-12', 3000], ['2026-11-02', -7000, 'Elders']]);
    await runMailStep(t.db, NOW, mailbox([REFUND, ORDER], { order: extraction({}), refund: refund({ total_cents: 3000 }) }));
    expect(await t.links()).toEqual([[10000, null, 1]]);
    expect(await t.struck()).toEqual([]);
    expect((await t.seen()).shops).toEqual([['Elders', 7000], ['Shop', 7000]]);
  });

  test('paid later: nothing is owed and the shop cost nothing, or what was not refunded; no debit is taken', async () => {
    const klarna = extraction({ payment_method: 'klarna', bnpl: { plan: 'pay_later_30', instalments: [] } });
    const full = await bank([['2026-11-02', -10000, 'Elders']]);
    await runMailStep(full.db, NOW, mailbox([REFUND, ORDER], { order: klarna, refund: refund() }));
    expect(await full.links()).toEqual([[10000, '2026-11-10', null]]);
    expect(await full.seen()).toEqual({ shops: [['Elders', 10000]], owed: 0 });
    const part = await bank([['2026-11-02', -10000, 'Elders']]);
    await runMailStep(part.db, NOW, mailbox([REFUND, ORDER], { order: klarna, refund: refund({ total_cents: 3000 }) }));
    expect((await part.seen()).owed).toBe(7000);
    expect((await part.db.select().from(transactions)).map((x) => x.receiptId)).toEqual([null, 1]); // its own spend row, not the debit
  });

  test('not on the bank: a refunded order cost nothing, one refunded in part what is left', async () => {
    const full = await bank([]);
    await runMailStep(full.db, NOW, mailbox([REFUND, ORDER], { order: extraction({}), refund: refund() }));
    expect((await full.seen()).shops).toEqual([]);
    const part = await bank([]);
    await runMailStep(part.db, NOW, mailbox([REFUND, ORDER], { order: extraction({}), refund: refund({ total_cents: 3000 }) }));
    expect((await part.seen()).shops).toEqual([['Shop', 7000]]);
  });
});

// Reset keeps no memory of a refund: its mail is read again beside its order, or neither is.
describe('after a reset the refund counts again', () => {
  const klarna = extraction({ payment_method: 'klarna', bnpl: { plan: 'pay_later_30', instalments: [] } });
  const connect = (db: Awaited<ReturnType<typeof setup>>['db']) => insertMailAccount(db, { provider: 'gmail_api', address: 'a@b.nl', display: 'a', status: 'connected', secretRef: 's', createdAt: 't' })
    .then(() => db.update(mailSenders).set({ status: 'active' })); // a reset asks the owner about every sender again
  const owed = async (db: Awaited<ReturnType<typeof setup>>['db']) => (await listLiabilities(db, NOW)).reduce((sum, l) => sum + l.currentBalanceCents, 0);
  const state = async (db: Awaited<ReturnType<typeof setup>>['db']) => ({ receipts: (await db.select().from(receipts)).map((r) => [r.totalCents, r.refundedAt]), owed: await owed(db) });
  const REFUNDED = { receipts: [[10000, '2026-11-10']], owed: 0 };

  test('reset mail and connect again: refunded, nothing owed', async () => {
    const { db } = await setup();
    const box = mailbox([REFUND, ORDER], { order: klarna, refund: refund() });
    await runMailStep(db, NOW, box);
    expect(await state(db)).toEqual(REFUNDED);
    await resetArea(db, 'mail');
    await connect(db);
    await runMailStep(db, NOW, box);
    expect(await state(db)).toEqual(REFUNDED);
  });

  test('reset receipts: the mails are not read again, nothing comes back; with the mailbox connected again it is refunded', async () => {
    const { db } = await setup();
    const box = mailbox([REFUND, ORDER], { order: klarna, refund: refund() });
    await runMailStep(db, NOW, box);
    await resetArea(db, 'receipts');
    await runMailStep(db, NOW, { ...box, force: true });
    expect(await state(db)).toEqual({ receipts: [], owed: 0 });
    const [old] = await listMailAccounts(db);
    await deleteMailboxMessages(db, old.id);
    await deleteMailAccount(db, old.id);
    await connect(db);
    await runMailStep(db, NOW, box);
    expect(await state(db)).toEqual(REFUNDED);
  });
});

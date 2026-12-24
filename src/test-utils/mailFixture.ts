import { makeTestDb } from '@/data/__tests__/testDb';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { categoryIdByKey } from '@/data/repos/categories';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { listLiabilities } from '@/data/repos/liabilities';
import { insertMailAccount, listMailAccounts, upsertSender } from '@/data/repos/mail';
import { moneyTotals } from '@/data/repos/money';
import { upsertRule } from '@/data/repos/rules';
import { budgets, mailSenders, receipts, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { resolvePeriod } from '@/engine/period';
import { runMailStep } from '@/integrations/mail/sync';
import type { MailMessage, MailProvider } from '@/integrations/mail/types';
import { setTaskConfig } from '@/integrations/model';
import { shopTotals } from '@/services/stores/shopTotals';
import { postProcessNew } from '@/services/sync/postProcess';

// A mailbox, a bank and one sync over both, for the tests of which row a receipt or a refund lands on (not a test file itself).
// The file that uses it mocks '@/integrations/llm/secrets' (a key for the model, none for the classifier) and calls freezeClock.
export const NOW = new Date('2026-11-20T10:00:00Z');
const TODAY = '2026-11-20';
const SHOP = 'noreply@shop.nl';

/** Post-processing reads the wall clock: it stands at NOW for the whole file. */
export function freezeClock(): void {
  beforeAll(() => { jest.useFakeTimers({ now: NOW, doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
  afterAll(() => { jest.useRealTimers(); });
}

/** A mail that arrived at `at`; what the model reads in it is `says`. */
export interface TestMail { id: string; at: string; subject: string; says: object | object[] }
const extraction = (o: object) => ({ kind: 'purchase', merchant: 'Shop', order_id: '70012345', purchased_at: '2026-11-01', total_cents: 10000, currency: 'EUR', payment_method: 'ideal', items: [], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 0.95, ...o });
/** An order of € 100 at Shop on 1 Nov, unless said otherwise. */
export const orderMail = (o: { id?: string; at?: string; day?: string } & Record<string, unknown> = {}): TestMail => {
  const { id = 'order', day = '2026-11-01', at = `${day}T09:00:00Z`, ...says } = o;
  return { id, at, subject: 'Orderbevestiging', says: extraction({ purchased_at: day, ...says }) };
};
/** Its refund on 10 Nov: in full, unless said otherwise. */
export const refundMail = (o: { id?: string; day?: string; number?: string | null; cents?: number } & Record<string, unknown> = {}): TestMail => {
  const { id = 'refund', day = '2026-11-10', number = '70012345', cents = 10000, ...says } = o;
  return { id, at: `${day}T09:00:00Z`, subject: 'Terugbetaling van je order', says: extraction({ kind: 'refund', order_id: null, refund_of_order_id: number, purchased_at: day, total_cents: cents, payment_method: 'unknown', ...says }) };
};
export const klarna = (plan: 'pay_later_30' | 'pay_in_3' = 'pay_later_30') => ({ payment_method: 'klarna', bnpl: { plan, instalments: [] } });

/** Lists the mails newest first, as a real mailbox does. */
export function mailbox(mails: TestMail[]) {
  const list: MailMessage[] = [...mails].sort((a, b) => b.at.localeCompare(a.at)).map((m) => ({ id: m.id, from: SHOP, subject: m.subject, receivedAt: m.at, text: m.id, html: null, attachments: [] }));
  const provider: MailProvider = {
    id: 'gmail_api', profile: async () => ({ address: 'a@b.nl' }),
    listHeaders: async (_t, { skip, ...q }) => {
      if (q.subjectKeywords) return [];
      const known = skip ? await skip(list.map((m) => m.id)) : new Set<string>();
      return list.filter((m) => !known.has(m.id)).map(({ id, from, subject, receivedAt }) => ({ id, from, subject, receivedAt }));
    },
    getMessage: async (_t, id) => list.find((m) => m.id === id)!,
  };
  const fetchImpl = (async (_u: string, init: { body: string }) => {
    const text = (JSON.parse(init.body).messages[1].content as string).split('\n')[5]; // after FROM, SUBJECT, RECEIVED, CLASS and an empty line
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(mails.find((m) => m.id === text)!.says) } }] }) };
  }) as unknown as typeof fetch;
  return { provider, fetchImpl, tokenFor: async () => 'tok' };
}

/** `name`: whose row it is. `named`: post-processing has seen it already (an earlier sync brought it). */
export interface TestRow { day: string; cents: number; name?: string; named?: boolean }
const offline = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;

export async function mailWorld(o: { bank?: boolean } = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const cat = async (key: string) => (await categoryIdByKey(db, key))!;
  for (const [key, name, category] of [['name:SHOP', 'Shop', 'kleding'], ['name:ELDERS', 'Elders', 'kleding'], ['name:SHOP RETOUR', 'Shop Retour', 'terugbetaling']] as const) {
    await upsertRule(db, { merchantKey: key, displayName: name, categoryId: await cat(category), confidence: 1, source: 'seed' });
  }
  await db.insert(budgets).values({ categoryId: await cat('kleding'), limitCents: 20000, createdAt: 't' });
  const connectMail = async () => {
    await insertMailAccount(db, { provider: 'gmail_api', address: 'a@b.nl', display: 'a', status: 'connected', secretRef: 's', createdAt: 't' });
    await upsertSender(db, { addressPattern: SHOP, displayName: 'Shop', kindHint: 'purchase', status: 'active', seeded: 1 }, 't');
    await db.update(mailSenders).set({ status: 'active' }); // a reset asks the owner about every sender again
  };
  await connectMail();
  let account: number | null = null;
  let n = 0;
  const connectBank = async () => { account = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'enablebanking', currency: 'EUR' }); };
  if (o.bank !== false) await connectBank();
  /** The bank step: rows as the aggregator stores them, without a key or a name. */
  const bankRows = async (rows: TestRow[]) => (await insertTransactions(db, rows.map(({ day, cents, name = 'Shop', named }) => ({
    accountId: account!, bookingDate: day, amountCents: cents, currency: 'EUR', counterpartyName: name, descriptionRaw: name, merchantKey: named ? `name:${name.toUpperCase()}` : '', ...(named && { displayName: name }),
    source: 'enablebanking', dedupeHash: `eb:${++n}`, needsReview: 0, createdAt: 't',
  })))).inserted;
  /** One sync: the bank's rows, the mailbox (read anew), post-processing. */
  const sync = async (rows: TestRow[], mails: TestMail[] | null) => {
    const ids = await bankRows(rows);
    await runMailStep(db, NOW, mails ? { ...mailbox(mails), force: true } : { provider: mailbox([]).provider, tokenFor: async () => 'tok', force: true });
    await postProcessNew(db, ids, { fetchImpl: offline });
  };
  const november = { start: '2026-11-01', end: '2026-11-30', days: 30, left: 11 } as Parameters<typeof loadCycleInputs>[1];
  /** What each screen says about one period (November unless said otherwise). */
  const seen = async (from = november.start, to = november.end) => {
    const period = resolvePeriod({ kind: 'range', from, to }, { payday: 24, today: TODAY, firstBooking: '2026-01-01' });
    const cycle = { ...november, start: from, end: to };
    const inputs = await loadCycleInputs(db, cycle);
    return {
      shops: (await shopTotals(db, period, TODAY)).map((r) => [r.name, r.cents]),
      variable: inputs.variableSpentCents,
      budget: (await listBudgetsWithSpend(db, from, to))[0].spentCents,
      out: (await moneyTotals(db, period)).now.outCents,
    };
  };
  const owed = async () => (await listLiabilities(db, NOW)).reduce((a, l) => a + l.currentBalanceCents, 0);
  const instalments = async () => (await loadCycleInputs(db, { ...november, start: '2026-11-01', end: '2027-03-31' })).instalments.map((i) => [i.date, i.amountCents]);
  const orders = async () => (await db.select().from(receipts)).map((r) => ({ id: r.id, number: r.orderId, total: r.totalCents, refunded: r.refundedAt, tx: r.transactionId }));
  const rows = async () => db.select().from(transactions);
  return { db, sync, bankRows, connectMail, connectBank, seen, owed, instalments, orders, rows, account: async () => (await listMailAccounts(db))[0] };
}
export type MailWorld = Awaited<ReturnType<typeof mailWorld>>;

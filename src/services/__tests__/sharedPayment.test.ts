import { eq } from 'drizzle-orm';
import { categoryIdByKey } from '@/data/repos/categories';
import { addPurchase, deletePurchase } from '@/data/repos/liabilities';
import { shareDeltas } from '@/data/repos/myShare';
import { bookReceiptSpend, deleteReceipt, insertMailReceipt, linkReceipt, linkReceiptByOwner, listReceiptsPage, uncancelOrder } from '@/data/repos/receipts';
import { listSplits } from '@/data/repos/split';
import { liabilityPurchases, purchases, receipts, transactions } from '@/data/schema';
import { undoPayLater } from '@/integrations/liabilities/bnplCommon';
import type { Extraction } from '@/integrations/mail/extract';
import { applyCancellation, applyRefund } from '@/integrations/mail/match';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { postProcessNew } from '@/services/sync/postProcess';
import { buildLedgers } from '@/services/stores/purchases';
import { loadBalance } from '@/sharing/settle';
import { isShared, setShared, type ShareTarget } from '@/sharing/shareTarget';
import { bankRow, NOW, on, syncBoth, twoPhones, type Phone } from '@/sharing/testHelpers';
import { resetArea } from '../reset';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => null }));
jest.mock('@/integrations/receipts/registry', () => ({ receiptSources: () => [] }));
jest.mock('@/lib/logStore', () => ({ clearLogFiles: () => undefined }));
jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('@/sharing/testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('@/sharing/testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('@/sharing/testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8, D-5, D-6 and Task 5b: what happens to a shared payment when one of its two ends goes (the receipt, the debit), when both ends were shared, and
// when money comes back. Worked out on both phones: what counts for me, what counts for Sara, and the balance.
type Two = Awaited<ReturnType<typeof twoPhones>>;
const LATER = new Date('2026-10-09T10:00:00Z');
// What the repos do by themselves is dated by the phone's clock.
beforeAll(() => { jest.useFakeTimers({ now: LATER, doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterAll(() => { jest.useRealTimers(); });

const offline = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
const receipt = async (p: Phone, o: Partial<typeof receipts.$inferInsert> = {}) =>
  (await p.db.insert(receipts).values({ source: 'photo', merchant: 'Shop', purchasedAt: '2026-10-02', totalCents: 9000, status: 'confirmed', createdAt: 't', ...o }).returning({ id: receipts.id }))[0].id;
const debit = (t: Two, cents = 9000, day = '2026-10-04') => bankRow(t.a, { day, cents: -cents, category: CATEGORY_KEY.groceries });
const turn = (t: Two, target: ShareTarget, to: boolean, now = NOW) => on(t.a, () => setShared(t.a.db, target, to, {}, now));
const shared = (t: Two, target: ShareTarget) => on(t.a, () => isShared(t.a.db, target));
/** What counts for me and for Sara of everything in October, and what she owes, after both phones synced. */
async function figures(t: Two): Promise<{ me: number; sara: number; owed: number }> {
  await syncBoth(t.a, t.b, t.carrier, LATER);
  const of = async (p: Phone) => {
    const rows = await p.db.select({ cents: transactions.amountCents }).from(transactions);
    return (await on(p, () => shareDeltas(p.db, '2026-10-01', '2026-10-31'))).reduce((a, d) => a + d.cents, 0) - rows.reduce((a, r) => a + r.cents, 0);
  };
  const [mine, hers] = await Promise.all([t.a, t.b].map(async (p) => (await on(p, () => loadBalance(p.db, LATER)))!.rows[0].cents));
  expect(hers).toBe(mine === 0 ? 0 : -mine);
  return { me: await of(t.a), sara: await of(t.b), owed: mine };
}

describe('one of the two ends goes', () => {
  /** Shared at the till, the debit came two days later and was linked. */
  async function atTheTill() {
    const t = await twoPhones();
    const receiptId = await receipt(t.a);
    await turn(t, { kind: 'receipt', id: receiptId }, true);
    const tx = await debit(t);
    await on(t.a, () => linkReceipt(t.a.db, receiptId, tx, 1));
    expect(await figures(t)).toEqual({ me: 4500, sara: 4500, owed: 4500 });
    return { ...t, receiptId, tx };
  }

  test('"Reset receipts": the payment has the split from then on, and its switch is on', async () => {
    const t = await atTheTill();
    await on(t.a, () => resetArea(t.a.db, 'receipts'));
    expect(await figures(t)).toEqual({ me: 4500, sara: 4500, owed: 4500 });
    expect(await shared(t, { kind: 'transaction', id: t.tx })).toBe(true);
    expect(await t.a.db.select().from(purchases)).toMatchObject([{ transactionId: t.tx, receiptId: null, merchantKey: 'name:SHOP', purchasedAt: '2026-10-04', totalCents: 9000 }]);
  });

  test('the receipt is deleted: the same; a receipt that had no debit yet takes its split along', async () => {
    const t = await atTheTill();
    await on(t.a, () => deleteReceipt(t.a.db, t.receiptId));
    expect(await figures(t)).toEqual({ me: 4500, sara: 4500, owed: 4500 });

    const u = await twoPhones();
    const alone = await receipt(u.a);
    await turn(u, { kind: 'receipt', id: alone }, true);
    expect(await figures(u)).toEqual({ me: 0, sara: 4500, owed: 4500 });
    await on(u.a, () => deleteReceipt(u.a.db, alone));
    expect(await figures(u)).toEqual({ me: 0, sara: 0, owed: 0 });
  });

  test('"Reset receipts" or "Reset e-mail" with a shared receipt that still waits for its debit: nothing here would show the split, so it ends', async () => {
    for (const [area, source] of [['receipts', 'photo'], ['mail', 'mail']] as const) {
      const t = await twoPhones();
      await turn(t, { kind: 'receipt', id: await receipt(t.a, { source }) }, true);
      expect(await figures(t)).toEqual({ me: 0, sara: 4500, owed: 4500 });
      await on(t.a, () => resetArea(t.a.db, area));
      expect(await figures(t)).toEqual({ me: 0, sara: 0, owed: 0 });
      const tx = await debit(t); // offered as not shared: shared now she owes her half once
      await turn(t, { kind: 'transaction', id: tx }, true, LATER);
      expect(await figures(t)).toEqual({ me: 4500, sara: 4500, owed: 4500 });
    }
  });

  test('"Reset e-mail" with an order that was paid later: read again, the order finds its split', async () => {
    const t = await twoPhones();
    const order = () => on(t.a, async () => {
      const r = (await insertMailReceipt(t.a.db, { merchant: 'Shop', orderId: '70012345', purchasedAt: '2026-10-02', totalCents: 30900, paymentMethod: 'klarna', messageRef: 'gmail_api:1:m1', rawJson: '{}', items: [] } as never, NOW))!;
      return (await bookReceiptSpend(t.a.db, r.id, (await categoryIdByKey(t.a.db, CATEGORY_KEY.electronics))!, NOW))!;
    });
    const first = await order();
    await turn(t, { kind: 'transaction', id: first }, true);
    expect(await figures(t)).toEqual({ me: 15450, sara: 15450, owed: 15450 });
    await on(t.a, () => resetArea(t.a.db, 'mail'));
    expect((await figures(t)).owed).toBe(15450);
    const again = await order();
    await on(t.a, () => postProcessNew(t.a.db, [], { fetchImpl: offline }));
    expect(await shared(t, { kind: 'transaction', id: again })).toBe(true);
    expect(await figures(t)).toEqual({ me: 15450, sara: 15450, owed: 15450 });
  });

  test('"Not pay later" on a shared order: the split waits on the receipt, and is on the real debit when that comes', async () => {
    const t = await twoPhones();
    const receiptId = await receipt(t.a, { totalCents: 30900, source: 'mail' });
    const own = (await on(t.a, async () => bookReceiptSpend(t.a.db, receiptId, (await categoryIdByKey(t.a.db, CATEGORY_KEY.electronics))!, NOW)))!;
    await turn(t, { kind: 'transaction', id: own }, true);
    await on(t.a, () => undoPayLater(t.a.db, receiptId, LATER));
    expect(await figures(t)).toEqual({ me: 0, sara: 15450, owed: 15450 });
    expect(await shared(t, { kind: 'receipt', id: receiptId })).toBe(true);
    const tx = await debit(t, 30900);
    await on(t.a, () => linkReceipt(t.a.db, receiptId, tx, 1));
    expect([await figures(t), await shared(t, { kind: 'transaction', id: tx })]).toEqual([{ me: 15450, sara: 15450, owed: 15450 }, true]);
  });

  test('an order paid later that is deleted altogether is nobody\'s debt', async () => {
    const t = await twoPhones();
    const id = await on(t.a, () => addPurchase(t.a.db, { provider: 'klarna', merchant: 'Shop', amountCents: 30900, plan: 'in_3', categoryId: null, firstDue: null, date: '2026-10-02' }));
    const [{ tx }] = await t.a.db.select({ tx: liabilityPurchases.transactionId }).from(liabilityPurchases).where(eq(liabilityPurchases.id, id));
    await turn(t, { kind: 'transaction', id: tx! }, true);
    expect((await figures(t)).owed).toBe(15450);
    await on(t.a, () => deletePurchase(t.a.db, id));
    expect(await figures(t)).toEqual({ me: 0, sara: 0, owed: 0 });

    const u = await twoPhones();
    const receiptId = await receipt(u.a, { totalCents: 30900, source: 'mail' });
    const own = (await on(u.a, () => bookReceiptSpend(u.a.db, receiptId, null, NOW)))!;
    await turn(u, { kind: 'transaction', id: own }, true);
    await on(u.a, () => deleteReceipt(u.a.db, receiptId));
    expect(await figures(u)).toEqual({ me: 0, sara: 0, owed: 0 });
  });
});

describe('both ends were shared (D-6)', () => {
  test('joined by hand, the split that came first stays and the other ends: 45, 45, and she owes 45', async () => {
    const t = await twoPhones();
    const receiptId = await receipt(t.a);
    await turn(t, { kind: 'receipt', id: receiptId }, true);
    const tx = await debit(t);
    await turn(t, { kind: 'transaction', id: tx }, true);
    expect((await figures(t)).owed).toBe(9000); // two payments, as far as the app knows
    const first = (await listSplits(t.a.db))[0].purchaseShareId;
    expect(await on(t.a, () => linkReceiptByOwner(t.a.db, receiptId, tx))).toBe(true);
    expect(await figures(t)).toEqual({ me: 4500, sara: 4500, owed: 4500 });
    expect((await on(t.b, () => loadBalance(t.b.db, LATER)))!.entries).toHaveLength(1);
    expect(await on(t.a, () => linkReceiptByOwner(t.a.db, receiptId, tx))).toBe(false); // once
    // one switch for both, and off is off
    expect([await shared(t, { kind: 'transaction', id: tx }), await shared(t, { kind: 'receipt', id: receiptId })]).toEqual([true, true]);
    await turn(t, { kind: 'transaction', id: tx }, false, LATER);
    expect(await figures(t)).toEqual({ me: 9000, sara: 0, owed: 0 });
    expect((await listSplits(t.a.db)).filter((s) => s.purchaseShareId === first)).toHaveLength(2);
  });

  test('a receipt that is not shared joins a shared debit: nothing ends', async () => {
    const t = await twoPhones();
    const receiptId = await receipt(t.a), tx = await debit(t);
    await turn(t, { kind: 'transaction', id: tx }, true);
    expect(await on(t.a, () => linkReceiptByOwner(t.a.db, receiptId, tx))).toBe(false);
    expect([await shared(t, { kind: 'receipt', id: receiptId }), await figures(t)]).toEqual([true, { me: 4500, sara: 4500, owed: 4500 }]);
  });
});

describe('money back that a mail tells of (5b)', () => {
  const mail = (o: Partial<Extraction>): Extraction => ({ kind: 'refund', merchant: 'Shop', order_id: null, refund_of_order_id: '70012345', purchased_at: '2026-10-08', total_cents: 3000, currency: 'EUR', payment_method: 'unknown', items: [], bnpl: null, invoice: null, confidence: 1, ...o }) as unknown as Extraction;
  const order = (t: Two) => receipt(t.a, { source: 'mail', orderId: '70012345', externalId: 'mail:x', totalCents: 9000 });

  test('a part of a shared order comes back: once, on the day of the refund, off both parts; read again it changes nothing', async () => {
    const t = await twoPhones();
    const receiptId = await order(t), tx = await debit(t);
    await on(t.a, () => linkReceipt(t.a.db, receiptId, tx, 1));
    await turn(t, { kind: 'receipt', id: receiptId }, true);
    await syncBoth(t.a, t.b, t.carrier);
    for (let i = 0; i < 2; i++) await on(t.a, () => applyRefund(t.a.db, mail({}), LATER, { mail: { ref: 'm2', receivedAt: '2026-10-08T09:00:00Z' } as never }));
    await syncBoth(t.a, t.b, t.carrier, LATER);
    expect((await listSplits(t.b.db)).map((s) => [s.kind, s.since, s.amountCents])).toEqual([['purchase', '2026-10-04', 9000], ['correction', '2026-10-08', -3000]]);
    await bankRow(t.a, { day: '2026-10-09', cents: 3000, category: CATEGORY_KEY.refund });
    expect(await figures(t)).toEqual({ me: 3000, sara: 3000, owed: 3000 });
  });

  test('an order that waited for its debit is cancelled: she owes nothing; when it is charged after all she has her part again', async () => {
    const t = await twoPhones();
    const receiptId = await order(t);
    await turn(t, { kind: 'receipt', id: receiptId }, true);
    expect((await figures(t)).owed).toBe(4500);
    const cancelled = mail({ kind: 'purchase' as never, order_id: '70012345', refund_of_order_id: null, total_cents: 9000 });
    expect(await on(t.a, () => applyCancellation(t.a.db, cancelled, { ref: 'm3', receivedAt: '2026-10-08T09:00:00Z' } as never))).toBe('changed');
    expect(await figures(t)).toEqual({ me: 0, sara: 0, owed: 0 });
    const tx = await debit(t, 9000, '2026-10-08');
    await on(t.a, async () => { await uncancelOrder(t.a.db, receiptId); await linkReceipt(t.a.db, receiptId, tx, 1); }); // as the matcher does (rematchReceipts)
    expect(await figures(t)).toEqual({ me: 4500, sara: 4500, owed: 4500 });
  });
});

test('a receipt that is shared before its debit is under Shared, and the shop\'s total has it once', async () => {
  const t = await twoPhones();
  const [one, two] = [await receipt(t.a), await receipt(t.a, { purchasedAt: '2026-10-03' })];
  const total = async () => [...(await buildLedgers(t.a.db)).values()].reduce((a, l) => a + l.purchases.reduce((n, x) => n + x.cents, 0), 0);
  const before = await total();
  await turn(t, { kind: 'receipt', id: one }, true);
  expect(await total()).toBe(before);
  const page = async (scope: 'shared' | 'mine') => (await listReceiptsPage(t.a.db, { scope, limit: 10 })).map((r) => r.id);
  expect([await page('shared'), await page('mine')]).toEqual([[one], [two]]);
});

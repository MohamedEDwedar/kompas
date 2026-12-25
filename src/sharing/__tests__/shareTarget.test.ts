import { eq } from 'drizzle-orm';
import { categoryIdByKey } from '@/data/repos/categories';
import { changeCategory, upsertRule } from '@/data/repos/rules';
import { addItem, createList, listItems, removeItem, updateItem } from '@/data/repos/shopping';
import { listSplits, refundSplit } from '@/data/repos/split';
import { accounts, alerts, commitments, liabilities, liabilityPayments, purchases, receipts, shareSettlements, shareSplits, shoppingLists, transactions } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { renewDueLists } from '@/services/shopping/lists';
import { setShareDefault } from '../defaults';
import { setPrivate, setSharedType } from '../repo';
import { loadBalance } from '../settle';
import { canShare, isShared, setShared, type ShareTarget } from '../shareTarget';
import { bankRow, NOW, on, outbox, phone, syncBoth, twoPhones, type Phone } from '../testHelpers';
import { createHousehold } from '../household';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8, Task 5: one switch for a payment, a receipt, a fixed cost and a list. a is my phone, b is Sara's.
const LATER = new Date('2026-10-09T10:00:00Z');
// What a repo dates by the phone's own clock (changeCategory) is of this day too: a record from the future is refused by the other phone.
beforeAll(() => { jest.useFakeTimers({ now: NOW, doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterAll(() => { jest.useRealTimers(); });
type Two = Awaited<ReturnType<typeof twoPhones>>;
const shares = (p: Phone, t: ShareTarget) => on(p, () => isShared(p.db, t));
const may = (p: Phone, t: ShareTarget) => on(p, () => canShare(p.db, t));
const turn = (p: Phone, t: ShareTarget, to: boolean, now = NOW, o: Parameters<typeof setShared>[3] = {}) => on(p, () => setShared(p.db, t, to, o, now));
const owed = async (p: Phone, now = NOW) => (await on(p, () => loadBalance(p.db, now)))!.rows[0].cents;
const partsOf = async (p: Phone) => (await listSplits(p.db)).map((s) => JSON.parse(s.sharesJson ?? 'null') as Record<string, number> | null);
const pay = (t: Two, o: Partial<typeof transactions.$inferInsert> & { cents?: number; day?: string; category?: string | null } = {}) => {
  const { cents = -9000, day = '2026-10-02', category = CATEGORY_KEY.groceries, ...rest } = o;
  return bankRow(t.a, { day, cents, category, ...rest });
};
const tx = (id: number): ShareTarget => ({ kind: 'transaction', id });
const receipt = async (p: Phone, o: Partial<typeof receipts.$inferInsert> = {}) =>
  (await p.db.insert(receipts).values({ source: 'photo', merchant: 'Shop', purchasedAt: '2026-10-02', totalCents: 9000, status: 'confirmed', createdAt: 't', ...o }).returning({ id: receipts.id }))[0].id;
const cost = async (p: Phone, o: Partial<typeof commitments.$inferInsert> = {}) => (await p.db.insert(commitments).values({
  label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 24, categoryId: (await categoryIdByKey(p.db, CATEGORY_KEY.housing))!, confirmed: 1, active: 1, ...o,
}).returning({ id: commitments.id }))[0].id;

describe('a payment', () => {
  test('on: the default of its category, on this day\'s members; on again changes nothing, also not a division the owner chose', async () => {
    const t = await twoPhones();
    const id = await pay(t);
    await setShareDefault(t.a.db, CATEGORY_KEY.groceries, { mode: 'custom', percents: { [t.A]: 60, [t.B]: 40 } });
    expect([await shares(t.a, tx(id)), await may(t.a, tx(id))]).toEqual([false, true]);
    await turn(t.a, tx(id), true);
    expect(await partsOf(t.a)).toEqual([{ [t.A]: 5400, [t.B]: 3600 }]);
    expect(await listSplits(t.a.db)).toMatchObject([{ kind: 'purchase', label: 'Shop', amountCents: 9000, mode: 'custom', since: '2026-10-02', categoryKey: CATEGORY_KEY.groceries, payerId: t.A }]);
    await setShareDefault(t.a.db, CATEGORY_KEY.groceries, { mode: 'equal' });
    await turn(t.a, tx(id), true);
    expect(await partsOf(t.a)).toEqual([{ [t.A]: 5400, [t.B]: 3600 }]);
    expect(await t.a.db.select().from(purchases)).toHaveLength(1);
    await syncBoth(t.a, t.b, t.carrier);
    expect([await owed(t.a), await owed(t.b)]).toEqual([3600, -3600]);
  });

  test('without a default it is half; by income without two incomes is half too, and says so; a split that is given wins', async () => {
    const t = await twoPhones();
    const [one, two, three] = [await pay(t), await pay(t), await pay(t)];
    await turn(t.a, tx(one), true);
    await turn(t.a, tx(two), true, NOW, { split: { mode: 'income' } });
    await turn(t.a, tx(three), true, NOW, { payerId: t.A, split: { mode: 'custom', percents: { [t.A]: 0, [t.B]: 100 } } });
    expect(await partsOf(t.a)).toEqual([{ [t.A]: 4500, [t.B]: 4500 }, { [t.A]: 4500, [t.B]: 4500 }, { [t.A]: 0, [t.B]: 9000 }]);
    expect((await listSplits(t.a.db)).map((s) => s.mode)).toEqual(['equal', 'equal', 'custom']);
  });

  test('off: she owes nothing from today; on again it is the same purchase', async () => {
    const t = await twoPhones();
    const id = await pay(t);
    await turn(t.a, tx(id), true);
    await syncBoth(t.a, t.b, t.carrier);
    await turn(t.a, tx(id), false, LATER);
    await turn(t.a, tx(id), false, LATER);
    expect([await shares(t.a, tx(id)), await owed(t.a, LATER)]).toEqual([false, 0]);
    await turn(t.a, tx(id), true, LATER);
    await syncBoth(t.a, t.b, t.carrier, LATER);
    expect([await shares(t.a, tx(id)), await owed(t.a, LATER), await owed(t.b, LATER)]).toEqual([true, 4500, -4500]);
    expect(await t.a.db.select().from(purchases)).toHaveLength(1);
  });

  test('another payer is refused: every other phone would refuse the split', async () => {
    const t = await twoPhones();
    const id = await pay(t);
    await expect(turn(t.a, tx(id), true, NOW, { payerId: t.B })).rejects.toThrow('share: payer');
    expect(await listSplits(t.a.db)).toEqual([]);
  });

  test('money that had come back before it was shared is not shared', async () => {
    const t = await twoPhones();
    const receiptId = await receipt(t.a);
    const id = await pay(t, { receiptId });
    await t.a.db.update(receipts).set({ transactionId: id }).where(eq(receipts.id, receiptId));
    await t.a.db.insert(alerts).values({ kind: 'refund_received', dedupeKey: `refund_received:${receiptId}:4000:2026-10-03`, severity: 'info', payloadJson: JSON.stringify({ merchant: 'Shop', cents: 4000 }), createdAt: 't' });
    await turn(t.a, tx(id), true);
    expect(await partsOf(t.a)).toEqual([{ [t.A]: 2500, [t.B]: 2500 }]);
  });

  test('looking at the switch writes nothing', async () => {
    const t = await twoPhones();
    const id = await pay(t), receiptId = await receipt(t.a);
    const before = await outbox(t.a.db);
    for (const target of [tx(id), { kind: 'receipt', id: receiptId } as const]) { await shares(t.a, target); await may(t.a, target); }
    expect([await t.a.db.select().from(purchases), await outbox(t.a.db)]).toEqual([[], before]);
  });

  test('its new category goes to her: chosen by the owner, or found by the app before the next sync; one that is no spending does not', async () => {
    const t = await twoPhones();
    const id = await pay(t, { category: null });
    const cat = async (key: string) => (await categoryIdByKey(t.a.db, key))!;
    const there = async () => { await syncBoth(t.a, t.b, t.carrier); return (await listSplits(t.b.db)).map((s) => s.categoryKey); };
    await turn(t.a, tx(id), true);
    expect(await there()).toEqual([null]);
    await t.a.db.update(transactions).set({ categoryId: await cat(CATEGORY_KEY.household) }).where(eq(transactions.id, id));
    expect(await there()).toEqual([CATEGORY_KEY.household]);
    await on(t.a, async () => changeCategory(t.a.db, { txId: id, categoryId: await cat(CATEGORY_KEY.clothing), applyToEarlier: false }));
    expect((await outbox(t.a.db)).map((r) => (JSON.parse(r.record) as { field: string; value: unknown }).value)).toEqual([CATEGORY_KEY.clothing]);
    expect(await there()).toEqual([CATEGORY_KEY.clothing]);
    await t.a.db.update(transactions).set({ categoryId: await cat(CATEGORY_KEY.transfer) }).where(eq(transactions.id, id));
    expect(await there()).toEqual([CATEGORY_KEY.clothing]);
    await turn(t.a, tx(id), false, LATER);
    await t.a.db.update(transactions).set({ categoryId: await cat(CATEGORY_KEY.health) }).where(eq(transactions.id, id));
    await syncBoth(t.a, t.b, t.carrier, LATER);
    expect((await listSplits(t.b.db)).map((s) => s.categoryKey)).toEqual([CATEGORY_KEY.clothing, CATEGORY_KEY.clothing]); // no longer shared: it is mine alone
  });
});

describe('what cannot be shared', () => {
  test.each<[string, string, (t: Two) => Promise<number>]>([
    ['money in', 'credit', (t) => pay(t, { cents: 9000 })],
    ['a debit of a fixed cost', 'fixed-cost', async (t) => pay(t, { commitmentId: await cost(t.a) })],
    ['a transfer to an own account', 'own-transfer', async (t) => { const [a] = await t.a.db.select().from(accounts); return pay(t, { counterpartyIban: a.iban, category: null }); }],
    ['a row filed as own transfer', 'own-transfer', (t) => pay(t, { category: CATEGORY_KEY.transfer })],
    ['savings', 'savings', (t) => pay(t, { category: CATEGORY_KEY.savings })],
    ['a cash withdrawal', 'cash', (t) => pay(t, { category: CATEGORY_KEY.cash })],
    ['a provider\'s instalment', 'instalment', async (t) => {
      const id = await pay(t);
      const [l] = await t.a.db.insert(liabilities).values({ label: 'P', provider: 'klarna', openingBalanceCents: 0, currentBalanceCents: 0, updatedAt: 't' }).returning({ id: liabilities.id });
      await t.a.db.insert(liabilityPayments).values({ liabilityId: l.id, transactionId: id, amountCents: 9000, date: '2026-10-02' });
      return id;
    }],
    ['a debit that paid the other one back', 'settle-up', async (t) => {
      const id = await pay(t);
      await t.a.db.insert(shareSettlements).values({ fromId: t.A, toId: t.B, amountCents: 9000, day: '2026-10-02', transactionId: id, createdAt: 't' });
      return id;
    }],
    ['a purchase the owner made Private', 'private', async (t) => {
      const id = await pay(t);
      await t.a.db.insert(purchases).values({ source: 'mail', merchant: 'Shop', merchantKey: 'name:SHOP', purchasedAt: '2026-10-02', totalCents: 9000, status: 'matched', transactionId: id, private: 1, createdAt: 't' });
      return id;
    }],
    ['a purchase that came back in full', 'refunded', (t) => pay(t, { refundedAt: '2026-10-03' })],
    ['a row that is gone', 'gone', async () => 9999],
  ])('%s', async (_what, why, make) => {
    const t = await twoPhones();
    const id = await make(t);
    expect(await may(t.a, tx(id))).toBe(why);
    await expect(turn(t.a, tx(id), true)).rejects.toThrow(`share: ${why}`);
    expect(await listSplits(t.a.db)).toEqual([]);
  });

  test('a receipt: Private, refunded, empty, or linked to a debit that cannot be', async () => {
    const t = await twoPhones();
    const of = async (o: Partial<typeof receipts.$inferInsert>) => may(t.a, { kind: 'receipt', id: await receipt(t.a, o) });
    expect([await of({}), await of({ private: 1 }), await of({ refundedAt: '2026-10-03' }), await of({ totalCents: 0 }), await of({ transactionId: await pay(t, { category: CATEGORY_KEY.cash }) })])
      .toEqual([true, 'private', 'refunded', 'no-amount', 'cash']);
  });

  test('a fixed cost: an estimate, also after the owner corrected it (C6, F-2), one without an amount, savings, one that ended', async () => {
    const t = await twoPhones();
    const of = async (o: Partial<typeof commitments.$inferInsert>) => may(t.a, { kind: 'commitment', id: await cost(t.a, o) });
    expect([await of({}), await of({ merchantKey: 'provision:3', cadence: 'yearly', dueMonth: 3 }), await of({ merchantKey: 'provision:4', cadence: 'yearly', dueMonth: 3, detectedJson: '{"edited":true}' }), await of({ amountUnknown: 1 }), await of({ categoryId: (await categoryIdByKey(t.a.db, CATEGORY_KEY.savings))! }), await of({ active: 0 })])
      .toEqual([true, 'estimate', 'estimate', 'no-amount', 'savings', 'gone']);
  });

  test('with nobody to share with nothing is offered', async () => {
    const alone = phone();
    expect(await may(alone, tx(1))).toBe('nobody');
    await on(alone, () => createHousehold(alone.db, 'Home', 'Sam', NOW));
    expect(await may(alone, tx(1))).toBe('nobody');
  });

  test('a switch that is on is always there, whatever the payment became: found to be a fixed cost, filed as savings, refunded in part', async () => {
    const t = await twoPhones();
    const id = await pay(t);
    await turn(t.a, tx(id), true);
    const changes: Partial<typeof transactions.$inferInsert>[] = [{ commitmentId: await cost(t.a) }, { categoryId: (await categoryIdByKey(t.a.db, CATEGORY_KEY.savings))! }, { refundedAt: '2026-10-03' }];
    for (const set of changes) {
      await t.a.db.update(transactions).set(set).where(eq(transactions.id, id));
      expect(await may(t.a, tx(id))).toBe(true);
    }
    await turn(t.a, tx(id), false);
    expect([await shares(t.a, tx(id)), await may(t.a, tx(id))]).toEqual([false, 'fixed-cost']);
  });
});

describe('a receipt', () => {
  test('shared at the till, before its debit: the category is that of the shop; when the debit comes it is one switch and one split', async () => {
    const t = await twoPhones();
    await upsertRule(t.a.db, { merchantKey: 'name:SHOP', displayName: 'Shop', categoryId: (await categoryIdByKey(t.a.db, CATEGORY_KEY.household))!, confidence: 1, source: 'manual' });
    const target = { kind: 'receipt', id: await receipt(t.a) } as const;
    await turn(t.a, target, true);
    expect(await listSplits(t.a.db)).toMatchObject([{ label: 'Shop', amountCents: 9000, since: '2026-10-02', categoryKey: CATEGORY_KEY.household }]);
    const id = await pay(t, { day: '2026-10-04' });
    await t.a.db.update(receipts).set({ transactionId: id }).where(eq(receipts.id, target.id));
    expect([await shares(t.a, tx(id)), await shares(t.a, target)]).toEqual([true, true]);
    await turn(t.a, tx(id), true); // on already
    expect(await listSplits(t.a.db)).toHaveLength(1);
    await turn(t.a, tx(id), false); // one switch: off on the payment is off on the receipt
    expect([await shares(t.a, target), await owed(t.a)]).toEqual([false, 0]);
  });

  test('one that is linked shares its debit; a second receipt without a debit has a purchase of its own', async () => {
    const t = await twoPhones();
    const id = await pay(t);
    const linked = await receipt(t.a, { transactionId: id }), loose = await receipt(t.a, { merchant: 'Elders', totalCents: 1500 });
    for (const r of [linked, loose, linked]) await turn(t.a, { kind: 'receipt', id: r }, true);
    expect((await t.a.db.select().from(purchases)).map((p) => [p.transactionId, p.receiptId, p.dedupeHash])).toEqual([[id, null, `split-tx:${id}`], [null, loose, `split-rc:${loose}`]]);
    expect(await shares(t.a, tx(id))).toBe(true);
  });
});

describe('a fixed cost', () => {
  test('on: from today in Amsterdam, with its own category; on again keeps 60 / 40; off before it was due leaves no trace', async () => {
    const t = await twoPhones();
    const target = { kind: 'commitment', id: await cost(t.a) } as const;
    const midnight = new Date('2026-10-04T22:30:00Z'); // the 5th in Amsterdam
    await turn(t.a, target, true, midnight, { split: { mode: 'custom', percents: { [t.A]: 60, [t.B]: 40 } } });
    expect(await listSplits(t.a.db)).toMatchObject([{ kind: 'commitment', label: 'Rent', amountCents: 99000, since: '2026-10-05', cadence: 'monthly', dueDay: 24, categoryKey: CATEGORY_KEY.housing, mode: 'custom' }]);
    await turn(t.a, target, true, LATER);
    expect((await listSplits(t.a.db)).map((s) => s.mode)).toEqual(['custom']);
    await syncBoth(t.a, t.b, t.carrier, LATER);
    expect([await shares(t.a, target), await owed(t.b, new Date('2026-10-25T10:00:00Z'))]).toEqual([true, -39600]);
    await turn(t.a, target, false, LATER);
    await syncBoth(t.a, t.b, t.carrier, LATER);
    expect([await shares(t.a, target), await t.a.db.select().from(shareSplits), await t.b.db.select().from(shareSplits)]).toEqual([false, [], []]);
  });
});

describe('a shopping list', () => {
  const list = (p: Phone, name: string, o: { private?: boolean } = {}, now = NOW) => on(p, () => createList(p.db, { name, rhythm: 'week', startsOn: '2026-09-28', endsOn: '2026-10-04', stores: ['shop'], ...o }, now));
  const add = (p: Phone, listId: number, text: string, o: { private?: boolean } = {}) => on(p, () => addItem(p.db, { listId, text, productId: null, origin: 'typed', ...o }, NOW));
  const there = async (p: Phone) => Object.fromEntries(await Promise.all((await p.db.select().from(shoppingLists)).map(async (l) => [l.name, (await listItems(p.db, l.id)).map((i) => i.text).sort()] as const)));

  test('it arrives on a phone where lists were never on, and none of hers comes back with it; after she switched lists off nothing arrives', async () => {
    const t = await twoPhones();
    const hers = await list(t.b, 'Gifts');
    await add(t.b, hers, 'For Sam');
    await turn(t.a, { kind: 'list', id: await list(t.a, 'Party') }, true);
    await syncBoth(t.a, t.b, t.carrier);
    await add(t.b, hers, 'A surprise');
    await syncBoth(t.b, t.a, t.carrier);
    expect([Object.keys(await there(t.a)), Object.keys(await there(t.b)).sort()]).toEqual([['Party'], ['Gifts', 'Party']]);
    const [party] = (await t.b.db.select().from(shoppingLists)).filter((l) => l.name === 'Party');
    await add(t.b, party.id, 'Balloons'); // and what she adds to it comes to me
    await syncBoth(t.b, t.a, t.carrier);
    expect(await there(t.a)).toEqual({ Party: ['Balloons'] });

    const u = await twoPhones();
    await on(u.b, () => setSharedType(u.b.db, 'list', true));
    await on(u.b, () => setSharedType(u.b.db, 'list', false));
    await turn(u.a, { kind: 'list', id: await list(u.a, 'Party') }, true);
    await syncBoth(u.a, u.b, u.carrier);
    expect(await there(u.b)).toEqual({});
  });

  test('only that list goes: the others, a closed one too, become Private first, and one made later starts Private', async () => {
    const t = await twoPhones();
    const [party, home, old] = [await list(t.a, 'Party'), await list(t.a, 'Home'), await list(t.a, 'Old')];
    await t.a.db.update(shoppingLists).set({ status: 'done' }).where(eq(shoppingLists.id, old));
    for (const [id, text] of [[party, 'Balloons'], [home, 'Milk'], [old, 'Bread']] as const) await add(t.a, id, text);
    await add(t.a, party, 'Surprise', { private: true });
    await turn(t.a, { kind: 'list', id: party }, true);
    const later = await list(t.a, 'Later');
    await add(t.a, later, 'Secret');
    await syncBoth(t.a, t.b, t.carrier);
    await syncBoth(t.a, t.b, t.carrier);
    expect(await there(t.b)).toEqual({ Party: ['Balloons'] });
    expect(await Promise.all([party, home, old, later].map((id) => shares(t.a, { kind: 'list', id })))).toEqual([true, false, false, false]);
    await turn(t.a, { kind: 'list', id: later }, true);
    await syncBoth(t.a, t.b, t.carrier);
    expect(await there(t.b)).toEqual({ Party: ['Balloons'], Later: ['Secret'] });
  });

  test('the next one of a repeating list takes its switch', async () => {
    const t = await twoPhones();
    const [party, home] = [await list(t.a, 'Party'), await list(t.a, 'Home')];
    await turn(t.a, { kind: 'list', id: party }, true);
    await on(t.a, () => renewDueLists(t.a.db, new Date('2026-10-06T08:00:00Z')));
    const next = (await t.a.db.select().from(shoppingLists)).filter((l) => ![party, home].includes(l.id));
    expect(next.map((l) => [l.name, l.private]).sort()).toEqual([['Home', 1], ['Party', 0]]);
  });

  test('all lists are on in Settings: only this list\'s own flag changes. Shared one by one, the switch there stops those and starts them again, and shares no other (E-8)', async () => {
    const t = await twoPhones();
    await on(t.a, () => setSharedType(t.a.db, 'list', true));
    const [party, home] = [await list(t.a, 'Party', { private: true }), await list(t.a, 'Home')];
    await turn(t.a, { kind: 'list', id: party }, true);
    expect((await t.a.db.select().from(shoppingLists)).map((l) => l.private)).toEqual([0, 0]);
    expect(await shares(t.a, { kind: 'list', id: home })).toBe(true);

    const u = await twoPhones();
    const [mine, other] = [await list(u.a, 'Party'), await list(u.a, 'Home')];
    await turn(u.a, { kind: 'list', id: mine }, true);
    for (const shown of [false, true]) {
      await on(u.a, () => setSharedType(u.a.db, 'list', shown));
      expect([await shares(u.a, { kind: 'list', id: mine }), await shares(u.a, { kind: 'list', id: other }), await shares(u.a, { kind: 'list', id: await list(u.a, 'Later') })]).toEqual([shown, false, false]);
    }
    // None of them is shared any more: the switch is about all lists that are made from now on.
    await turn(u.a, { kind: 'list', id: mine }, false);
    await on(u.a, () => setSharedType(u.a.db, 'list', true));
    expect(await shares(u.a, { kind: 'list', id: await list(u.a, 'New') })).toBe(true);
  });

  test('off: she keeps what she has, and nothing goes any more; on again she has it as it is now, without what was taken off meanwhile', async () => {
    const t = await twoPhones();
    const party = await list(t.a, 'Party'), target = { kind: 'list', id: party } as const;
    const [cake, balloons] = [await add(t.a, party, 'Cake'), await add(t.a, party, 'Balloons')];
    await turn(t.a, target, true);
    await syncBoth(t.a, t.b, t.carrier);
    await turn(t.a, target, false, LATER);
    await on(t.a, async () => { await updateItem(t.a.db, balloons, { text: 'Red balloons' }, LATER); await removeItem(t.a.db, cake, LATER); });
    await add(t.a, party, 'Candles');
    await syncBoth(t.a, t.b, t.carrier, LATER); // a sync in between drops the links of rows that are gone
    expect(await there(t.b)).toEqual({ Party: ['Balloons', 'Cake'] });
    await turn(t.a, target, true, LATER);
    await syncBoth(t.a, t.b, t.carrier, LATER);
    expect(await there(t.b)).toEqual({ Party: ['Candles', 'Red balloons'] });
    expect(await there(t.a)).toEqual(await there(t.b));
  });

  test('an item that was made Private after it was shared, and taken off while the list was not: she keeps it, not even its going is sent', async () => {
    const t = await twoPhones();
    const party = await list(t.a, 'Party'), target = { kind: 'list', id: party } as const;
    const gift = await add(t.a, party, 'Gift');
    await turn(t.a, target, true);
    await syncBoth(t.a, t.b, t.carrier);
    await on(t.a, () => setPrivate(t.a.db, 'listItem', gift, true));
    await turn(t.a, target, false, LATER);
    await on(t.a, () => removeItem(t.a.db, gift, LATER));
    await turn(t.a, target, true, LATER);
    await syncBoth(t.a, t.b, t.carrier, LATER);
    expect(await there(t.b)).toEqual({ Party: ['Gift'] });
  });
});

test('the refund of a payment that the switch shared comes off both parts (5b)', async () => {
  const t = await twoPhones();
  const id = await pay(t);
  await turn(t.a, tx(id), true);
  await on(t.a, () => refundSplit(t.a.db, { transactionId: id }, { cents: 3000, day: '2026-10-04' }, NOW));
  await syncBoth(t.a, t.b, t.carrier);
  expect([await owed(t.a), await owed(t.b)]).toEqual([3000, -3000]);
});

test('two taps at once make one split', async () => {
  const t = await twoPhones();
  const id = await pay(t);
  await Promise.all([turn(t.a, tx(id), true), turn(t.a, tx(id), true)]);
  expect([await listSplits(t.a.db), await t.a.db.select().from(purchases)].map((l) => l.length)).toEqual([1, 1]);
});

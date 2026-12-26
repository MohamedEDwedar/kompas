import { and, eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { cancelWaitingOrder, deleteReceipt, forgetCancelled, insertReceipt, uncancelOrder } from '@/data/repos/receipts';
import { addItem, closeList, createList, deleteList, getList, listItems, listSignature, readListChecks, removeItem, saveQuotes, saveVerdicts, setListCheck, setPlannedDays, standingCheck, updateItem, updateList, type ListCheck } from '@/data/repos/shopping';
import { priceQuotes, settings, shoppingItems } from '@/data/schema';
import type { Offer } from '@/engine/priceTypes';
import { loadOpenLists } from '@/hooks/useLists';
import { itemNorm } from '@/normalise/item';
import { bindLink } from '@/sharing/repo';
import { listAdapter } from '@/sharing/adapters/list';
import { refreshListBest } from '../listBest';
import { EQUIVALENCE_VERSION } from '../shoppingQuestions';
import { listPriceModel } from '../prices';

// Clarity C11 step 5: the best shop of a list, kept after a check for the Shopping page, which works out no price itself. What it shows must
// be what the list says when it is opened, or nothing.
const NOW = new Date('2026-10-05T10:00:00Z');
const later = (h: number, m = 0) => new Date(NOW.getTime() + (h * 60 + m) * 60_000);
type Price = [text: string, store: string, cents: number, o?: { offer?: Offer; askedAt?: Date }];
/** Prices of one piece each, judged before to be the product. */
async function keep(db: Db, prices: Price[]): Promise<void> {
  const size = { sizeNorm: 1, unit: 'pc' as const };
  await saveVerdicts(db, prices.map(([text, store]) => ({ wantedNorm: itemNorm(text), store, titleNorm: itemNorm(text), ...size, verdict: 'use' as const, yes: 0.95, promptVersion: EQUIVALENCE_VERSION, judgedAt: NOW.toISOString() })));
  await saveQuotes(db, prices.map(([text, storeKey, priceCents, o]) => ({
    queryNorm: itemNorm(text), storeKey, sourceId: storeKey, kind: 'app' as const, title: text, ...size, priceCents, unitPriceCents: null,
    offerJson: o?.offer ? JSON.stringify(o.offer) : null, url: null, fetchedAt: (o?.askedAt ?? NOW).toISOString(), cachedAt: (o?.askedAt ?? NOW).toISOString(),
  })));
}
// milk and bread: Albert Heijn 3,00, Lidl 2,80
const PRICES: Price[] = [['melk', 'ah', 100], ['melk', 'lidl', 120], ['brood', 'ah', 200], ['brood', 'lidl', 160]];
async function listOf(prices: Price[] = PRICES, o: { shoppingDay?: string; stores?: string[] } = {}) {
  const { db, raw } = makeTestDb();
  const id = await createList(db, { name: 'Weekly', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: o.stores ?? ['ah', 'lidl'], shoppingDay: o.shoppingDay }, NOW);
  const ids: Record<string, number> = {};
  for (const t of new Set(prices.map((p) => p[0]))) ids[t] = await addItem(db, { listId: id, text: t, productId: null, origin: 'typed' }, NOW);
  await keep(db, prices);
  const shown = async (at = later(0, 5)) => (await loadOpenLists(db, at)).find((l) => l.id === id)!.best;
  /** What the list itself says at that moment. */
  const said = async (at: Date) => { const t = (await listPriceModel(db, (await getList(db, id))!, at, async () => null)).model?.totals[0]; return t?.best ? { store: t.store, cents: t.totalCents } : null; };
  return { db, raw, id, ids, shown, said };
}
const lidl = { store: 'lidl', cents: 280, estimated: false };
const ctx = { now: NOW } as Parameters<typeof listAdapter.apply>[3];
async function partnerClosed(db: Db, id: number): Promise<void> {
  await bindLink(db, 'list', id, `s${id}`);
  await listAdapter.apply(db, `s${id}`, { status: 'done' }, ctx);
}

test('after a check the list keeps its best shop and total, and the Shopping page shows them', async () => {
  const { db, id, shown, said } = await listOf();
  expect(await refreshListBest(db, id, NOW)).toMatchObject({ complete: true, best: lidl });
  expect(await shown()).toMatchObject(lidl);
  expect(await said(later(0, 5))).toEqual({ store: 'lidl', cents: 280 });
});

test('a total with a guess in it says so', async () => {
  const { db, id, shown } = await listOf([['melk', 'ah', 100], ['melk', 'lidl', 80], ['brood', 'ah', 200], ['brood', 'lidl', 120], ['kaas', 'ah', 300], ['kaas', 'lidl', 200], ['ei', 'ah', 400]]);
  await refreshListBest(db, id, NOW);
  expect(await shown()).toMatchObject({ store: 'lidl', cents: 667, estimated: true }); // 4,00 and the eggs at two thirds of 4,00
});

test('without a sure best shop none is kept, and the one that was kept goes', async () => {
  const old: ListCheck = { complete: true, failed: {}, sig: 'x', until: later(5).toISOString(), best: lidl };
  for (const [why, prices, complete] of [
    ['two shops equal to the cent', [['melk', 'ah', 100], ['melk', 'lidl', 120], ['brood', 'ah', 200], ['brood', 'lidl', 180]], true],
    ['one shop with the whole list', [['melk', 'ah', 100], ['melk', 'lidl', 120], ['brood', 'ah', 200]], true],
    ['the check left a question open', PRICES, false],
    ['no price', [], true],
  ] as [string, Price[], boolean][]) {
    const { db, id, shown } = await listOf(prices);
    await setListCheck(db, id, old);
    expect([why, (await refreshListBest(db, id, NOW, { complete, failed: {} }))?.best ?? null, (await readListChecks(db, [id])).get(id)?.best ?? null, await shown()]).toEqual([why, null, null, null]);
  }
});

describe('the list and the Shopping page follow the same kept outcome, also after a restart (S-21)', () => {
  // melk, brood and kaas at both; the eggs only at Albert Heijn
  const eggs: Price[] = [...PRICES, ['kaas', 'ah', 300], ['kaas', 'lidl', 240], ['ei', 'ah', 400]];
  const model = async (f: Awaited<ReturnType<typeof listOf>>) => (await listPriceModel(f.db, (await getList(f.db, f.id))!, later(0, 5), async () => null)).model!;
  test('a shop that did not answer about the eggs: no guess for them, no best and no saving, on both', async () => {
    const f = await listOf(eggs);
    await refreshListBest(f.db, f.id, NOW, { complete: false, failed: { lidl: [f.ids.ei] } });
    const m = await model(f);
    expect(m.items.get(f.ids.ei)!.lines.map((l) => l.store)).toEqual(['ah']);
    expect([m.totals.map((t) => t.best), m.cheaper.split, await f.shown()]).toEqual([[false, false], false, null]);
    await refreshListBest(f.db, f.id, NOW); // the next check got its answer
    expect((await model(f)).items.get(f.ids.ei)!.lines.map((l) => l.store).sort()).toEqual(['ah', 'lidl']);
  });
  test('a list that was changed since names nothing either, until it is checked again', async () => {
    const f = await listOf([['melk', 'ah', 300], ['melk', 'lidl', 500], ['brood', 'ah', 500], ['brood', 'lidl', 280]]);
    await refreshListBest(f.db, f.id, NOW);
    expect([await f.said(later(0, 5)), (await model(f)).cheaper.split]).toEqual([{ store: 'lidl', cents: 780 }, true]);
    await updateItem(f.db, f.ids.melk, { qty: 3 }, NOW);
    expect([await f.said(later(0, 5)), (await model(f)).cheaper.split]).toEqual([null, false]);
  });
  test('when another list\'s check brought a price that turns it round, the list no longer says it', async () => {
    const f = await listOf();
    await refreshListBest(f.db, f.id, NOW);
    await f.db.update(priceQuotes).set({ priceCents: 90 }).where(and(eq(priceQuotes.storeKey, 'ah'), eq(priceQuotes.queryNorm, 'brood')));
    expect((await model(f)).totals.map((t) => [t.store, t.best])).toEqual([['ah', false], ['lidl', false]]);
  });
});

describe('a list that changed no longer has the shop that was worked out for the old one', () => {
  const changes: [string, (f: Awaited<ReturnType<typeof listOf>>) => Promise<unknown>][] = [
    ['one product out and another in: the same number', async ({ db, id, ids }) => { await removeItem(db, ids.brood, NOW); await addItem(db, { listId: id, text: 'kaas', productId: null, origin: 'typed' }, NOW); }],
    ['another quantity', ({ db, ids }) => updateItem(db, ids.melk, { qty: 10 }, NOW)],
    ['another shop on the list', ({ db, id }) => updateList(db, id, { stores: ['ah', 'lidl', 'jumbo'] }, NOW)],
    ['another shopping day', ({ db, id }) => updateList(db, id, { shoppingDay: '2026-10-09' }, NOW)],
    ['a partner\'s edit that comes in by sync', ({ db, ids }) => db.update(shoppingItems).set({ text: 'volkoren brood' }).where(eq(shoppingItems.id, ids.brood))],
  ];
  test.each(changes)('%s', async (_what, change) => {
    const f = await listOf();
    await refreshListBest(f.db, f.id, NOW);
    expect(await f.shown()).toMatchObject(lidl);
    await change(f);
    expect(await f.shown()).toBeNull();
  });
  test('a tick, a new name and the order of the shops change nothing', async () => {
    const f = await listOf();
    await refreshListBest(f.db, f.id, NOW);
    await updateItem(f.db, f.ids.melk, { checked: 1, checkedAt: NOW.toISOString() }, NOW);
    await updateList(f.db, f.id, { name: 'Weekend', stores: ['lidl', 'ah'] }, NOW);
    expect(await f.shown()).toMatchObject(lidl);
  });
});

describe('it is shown as long as the list has the same prices', () => {
  test('six hours after they were asked, not after the last check', async () => {
    const f = await listOf(PRICES.map(([t, s, c], n): Price => [t, s, c, { askedAt: n === 0 ? later(-2) : NOW }]));
    await refreshListBest(f.db, f.id, NOW); // a second check, two hours after the first price was asked
    expect(await f.shown(later(3, 59))).toMatchObject(lidl);
    expect([await f.shown(later(4, 1)), await f.said(later(4, 1))]).toEqual([null, null]);
  });
  test('not past midnight: an offer that ended yesterday is no longer in the list\'s total', async () => {
    const offer: Offer = { kind: 'fixed_price', priceCents: 50, validFrom: null, validUntil: '2026-10-05', text: 'nu € 0,50' };
    const evening = new Date('2026-10-05T20:00:00Z');
    const f = await listOf([['melk', 'ah', 200, { offer, askedAt: evening }], ['melk', 'lidl', 120, { askedAt: evening }]]);
    await refreshListBest(f.db, f.id, evening);
    expect(await f.shown(new Date('2026-10-05T21:59:00Z'))).toMatchObject({ store: 'ah', cents: 50 });
    const night = new Date('2026-10-05T22:01:00Z');
    expect([await f.shown(night), await f.said(night)]).toEqual([null, null]); // Lidl is the cheaper one now; the next check says so
  });
  test('an offer that ends before the shopping day counts in neither', async () => {
    const offer: Offer = { kind: 'fixed_price', priceCents: 50, validFrom: null, validUntil: '2026-10-08', text: 'nu € 0,50' };
    const f = await listOf([['melk', 'ah', 200, { offer }], ['melk', 'lidl', 120]], { shoppingDay: '2026-10-10' });
    await refreshListBest(f.db, f.id, NOW);
    expect(await f.shown()).toMatchObject({ store: 'lidl', cents: 120 });
    expect(await f.said(later(0, 5))).toEqual({ store: 'lidl', cents: 120 });
  });
});

// Step 8: the page says that the list or the day changed; prices that are too old it no longer has, and says nothing about.
describe('what a check is worth later', () => {
  const evening = later(10); // 22:00 in Amsterdam
  const worth = async (asked: Date, change?: 'changed') => {
    const f = await listOf(PRICES.map(([text, store, cents]): Price => [text, store, cents, { askedAt: asked }]));
    await refreshListBest(f.db, f.id, asked);
    if (change) await updateItem(f.db, f.ids.melk, { qty: 3 }, asked);
    return async (at: Date) => (await standingCheck(f.db, (await getList(f.db, f.id))!, at))!.status;
  };
  test('six hours after the first question its prices go', async () => {
    const at = await worth(NOW);
    expect([await at(later(5, 59)), await at(later(6))]).toEqual(['stands', 'over']);
  });
  test('after midnight it is another day, until they go', async () => {
    const at = await worth(evening);
    expect([await at(later(11, 59)), await at(later(12)), await at(later(15, 59)), await at(later(16))]).toEqual(['stands', 'changed', 'changed', 'over']);
  });
  test('a list that was changed while it was asked about: the outcome is of the list that was asked about, with what it came to, and no later list is it (S-30, S-64)', async () => {
    const f = await listOf();
    const list = async () => (await getList(f.db, f.id))!, asked = await listSignature(f.db, await list());
    await updateItem(f.db, f.ids.melk, { qty: 3 }, NOW);
    await refreshListBest(f.db, f.id, NOW, { complete: true, failed: {} }, asked);
    const now = async () => { const { status, check } = (await standingCheck(f.db, await list(), later(0, 5)))!; return [status, check.complete, check.sig === asked, check.best]; };
    expect(await now()).toEqual(['changed', true, true, null]);
    await updateItem(f.db, f.ids.melk, { qty: 1 }, NOW); // changed back
    expect([await now(), await f.shown()]).toEqual([['changed', true, true, null], null]);
    await refreshListBest(f.db, f.id, NOW);
    expect(await now()).toEqual(['stands', true, true, lidl]);
  });
  test('another list, until they go', async () => {
    const at = await worth(NOW, 'changed');
    expect([await at(later(0, 1)), await at(later(6))]).toEqual(['changed', 'over']);
  });
});

test('it is read with the lists: one statement more, however many there are; a finished list shows none', async () => {
  const { db, raw, id } = await listOf();
  await refreshListBest(db, id, NOW);
  for (let n = 0; n < 12; n++) await createList(db, { name: `L${n}`, rhythm: 'once', startsOn: '2026-10-05', endsOn: '2026-10-05', stores: ['ah'] }, NOW);
  const sql: string[] = [];
  const orig = raw.prepare.bind(raw);
  (raw as unknown as { prepare: (q: string) => unknown }).prepare = (q: string) => { sql.push(q); return orig(q); };
  expect((await loadOpenLists(db, later(0, 5))).filter((l) => l.best).map((l) => l.id)).toEqual([id]);
  expect(sql).toHaveLength(3); // the lists, their items, the best shops
  await closeList(db, id, 'done', NOW);
  expect((await loadOpenLists(db, later(0, 5))).some((l) => l.best)).toBe(false);
});

test('a kept figure that cannot be read counts as none', async () => {
  const { db, id, shown } = await listOf();
  await refreshListBest(db, id, NOW);
  await db.update(settings).set({ value: '{' }).where(eq(settings.key, `list.check.${id}`));
  expect(await shown()).toBeNull();
});

test('it goes with its list, and with the receipts it may have been worked out from', async () => {
  const { db, id } = await listOf();
  const left = async () => (await db.select().from(settings)).map((r) => r.key).filter((k) => k.startsWith('list.'));
  const r = await insertReceipt(db, { source: 'photo', store: null, totalCents: 100, imagePath: null, rawJson: '{}', merchant: 'Lidl', purchasedAt: '2026-10-01' }, [{ name: 'melk', qty: 1, unitPriceCents: 100, lineTotalCents: 100, discountCents: 0 }]);
  await refreshListBest(db, id, NOW);
  expect(await left()).toEqual([`list.check.${id}`]);
  await deleteReceipt(db, r.id);
  expect(await left()).toEqual([]);
  await refreshListBest(db, id, NOW);
  await insertReceipt(db, { source: 'photo', store: null, totalCents: 100, imagePath: null, rawJson: '{}', merchant: 'Lidl', purchasedAt: '2026-10-02' }, []); // it can change the size that is usually bought
  expect(await left()).toEqual([]);
  // Finish list, a partner who finishes it, a partner who deletes it, the owner who deletes it
  for (const gone of [
    (l: number) => closeList(db, l, 'done', NOW), (l: number) => partnerClosed(db, l), (l: number) => listAdapter.remove(db, l, ctx), (l: number) => deleteList(db, l, NOW),
  ]) {
    const l = await createList(db, { name: 'L', rhythm: 'once', startsOn: '2026-10-05', endsOn: '2026-10-05', stores: [] }, NOW);
    await setListCheck(db, l, { complete: true, failed: {}, sig: 'x', until: later(5).toISOString(), best: lidl });
    await setPlannedDays(db, l, { 1: '2026-10-05' });
    expect(await left()).toHaveLength(2);
    await gone(l);
    expect(await left()).toEqual([]);
  }
  await deleteList(db, id, NOW);
  expect(await listItems(db, id)).toEqual([]);
});

// Ruling S-74: an order that was cancelled before it was paid is no price (sureLine), and one that goes on after all is one again. What a check kept of its lines, and what
// that check came to, must not outlive either.
test('an order that is cancelled, or goes on after all, takes the kept receipt prices and the outcomes of the checks along', async () => {
  const { db, id } = await listOf();
  const { id: order } = await insertReceipt(db, { source: 'mail', store: null, totalCents: 100, imagePath: null, rawJson: '{}', merchant: 'Lidl', purchasedAt: '2026-10-01' }, [{ name: 'melk', qty: 1, unitPriceCents: 100, lineTotalCents: 100, discountCents: 0 }]);
  const line = (store: string, sourceId: string, kind: 'receipt' | 'app') => ({ queryNorm: 'melk', storeKey: store, sourceId, kind, title: 'melk', sizeNorm: 1, unit: 'pc' as const, priceCents: 100, unitPriceCents: null, offerJson: null, url: null, fetchedAt: NOW.toISOString(), cachedAt: NOW.toISOString() });
  const kept = async () => [(await db.select().from(priceQuotes)).map((q) => q.sourceId).sort(), (await db.select().from(settings)).some((r) => r.key === `list.check.${id}`)];
  const after = async (change: () => Promise<unknown>) => {
    await db.delete(priceQuotes);
    await saveQuotes(db, [line('lidl', 'receipts', 'receipt'), line('ah', 'ah', 'app')]);
    await setListCheck(db, id, { complete: true, failed: {}, sig: 'x', until: later(5).toISOString(), best: lidl });
    await change();
    return kept();
  };
  const all = [['ah', 'receipts'], true], cleared = [['ah'], false];
  expect(await after(async () => undefined)).toEqual(all);
  expect(await after(() => cancelWaitingOrder(db, order, '2026-10-02', '2026-10-02T08:00:00.000Z'))).toEqual(cleared);
  expect(await after(() => cancelWaitingOrder(db, order, '2026-10-02', '2026-10-02T08:00:00.000Z'))).toEqual(all); // it was struck before: nothing changed
  expect(await after(() => uncancelOrder(db, order, '2026-10-01T08:00:00.000Z'))).toEqual(all); // an older mail says nothing
  expect(await after(() => uncancelOrder(db, order, '2026-10-03T08:00:00.000Z'))).toEqual(cleared);
  expect(await after(() => uncancelOrder(db, order))).toEqual(all); // it is not cancelled any more
  await cancelWaitingOrder(db, order, '2026-10-04', '2026-10-04T08:00:00.000Z');
  expect(await after(() => forgetCancelled(db, order))).toEqual(cleared); // its refund came, so it was paid: its lines are prices again
});

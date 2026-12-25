// src/data/repos/__tests__/receiptsList.test.ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { receipts, receiptItems, shareSplits, transactions } from '@/data/schema';
import * as descriptors from '@/integrations/receipts/descriptors';
import type { Scope } from '@/sharing/scope';
import { listReceiptsPage, type ReceiptListFilter } from '../receipts';

async function setup() {
  const { db, raw } = makeTestDb();
  const { tx, rent } = await seedMoney(db);
  const t = await tx('2026-09-10', -2500, 'name:lidl', { category: 'boodschappen', name: 'Lidl' });
  const add = async (o: { source: string; merchant: string; at: string; cents: number; txId?: number | null; raw?: string | null; ext: string; items?: string[]; refundedAt?: string }) => {
    const [r] = await db.insert(receipts).values({ source: o.source, externalId: o.ext, merchant: o.merchant, purchasedAt: o.at, totalCents: o.cents, transactionId: o.txId ?? null, rawJson: o.raw === undefined ? '{}' : o.raw, refundedAt: o.refundedAt, status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
    for (const n of o.items ?? []) await db.insert(receiptItems).values({ receiptId: r.id, name: n, lineTotalCents: 100 });
    if (o.txId) await db.update(transactions).set({ receiptId: r.id }).where(eq(transactions.id, o.txId));
    return r.id;
  };
  const lidl = await add({ source: 'lidl', merchant: 'Lidl', at: '2026-09-10T16:00:00.000Z', cents: 2500, txId: t, ext: 'a', items: ['Melk', 'Brood'] });
  const bol = await add({ source: 'mail', merchant: 'bol.com', at: '2026-09-09T10:00:00.000Z', cents: 5000, ext: 'b', items: ['T-shirt'] });
  const scan = await add({ source: 'photo', merchant: 'Jumbo', at: '2026-09-08T10:00:00.000Z', cents: 900, ext: 'c' });
  const hand = await add({ source: 'photo', merchant: 'Markt', at: '2026-09-07T10:00:00.000Z', cents: 400, raw: null, ext: 'd' });
  const ids = async (f: Partial<ReceiptListFilter> = {}) => (await listReceiptsPage(db, { limit: 50, ...f })).map((r) => r.id);
  /** Every page of `size`, following the keyset cursor. */
  const paged = async (size: number, f: Partial<ReceiptListFilter> = {}) => {
    const out: number[] = [];
    let after: ReceiptListFilter['after'] = null;
    for (;;) {
      const page: Awaited<ReturnType<typeof listReceiptsPage>> = await listReceiptsPage(db, { ...f, limit: size, after });
      out.push(...page.map((r) => r.id));
      if (page.length < size || out.length > 100) return out;
      const last = page[page.length - 1];
      after = { purchasedAt: last.purchasedAt, id: last.id };
    }
  };
  return { db, raw, rent, tx, add, ids, paged, lidl, bol, scan, hand };
}

test('newest first, with linked state, item count and the manual flag', async () => {
  const { db, lidl, bol, scan, hand } = await setup();
  const rows = await listReceiptsPage(db, { limit: 10 });
  expect(rows.map((r) => r.id)).toEqual([lidl, bol, scan, hand]);
  expect(rows[0]).toEqual({ id: lidl, source: 'lidl', merchant: 'Lidl', manual: false, purchasedAt: '2026-09-10T16:00:00.000Z', totalCents: 2500, linked: true, refunded: false, itemCount: 2 });
  expect(rows[1]).toMatchObject({ linked: false, itemCount: 1 });
  expect(rows[3].manual).toBe(true);
});

test('a refunded receipt is listed, and marked', async () => {
  const { db, raw, lidl } = await setup();
  raw.prepare(`update receipts set refunded_at = '2026-09-11' where id = ?`).run(lidl);
  expect((await listReceiptsPage(db, { limit: 10 })).filter((r) => r.refunded).map((r) => r.id)).toEqual([lidl]);
});

test('filter by source and by linked state, search by shop or item', async () => {
  const { ids, lidl, bol, scan, hand } = await setup();
  expect(await ids({ source: 'email' })).toEqual([bol]);
  expect(await ids({ source: 'shop' })).toEqual([lidl]);
  expect(await ids({ source: 'scan' })).toEqual([scan]);
  expect(await ids({ source: 'hand' })).toEqual([hand]);
  expect(await ids({ linked: false })).toEqual([bol, scan, hand]);
  expect(await ids({ linked: true })).toEqual([lidl]);
  expect(await ids({ search: 'bol' })).toEqual([bol]);
  expect(await ids({ search: ' BROOD ' })).toEqual([lidl]);
  expect(await ids({ search: '   ' })).toEqual([lidl, bol, scan, hand]);
});

test('a refunded receipt stays listed; an unknown source is listed when no source is asked', async () => {
  const { add, ids, lidl, bol, scan, hand } = await setup();
  const refunded = await add({ source: 'mail', merchant: 'Zalando', at: '2026-09-06', cents: 100, ext: 'r', refundedAt: '2026-09-09' });
  const old = await add({ source: 'gone-shop', merchant: 'Oud', at: '2026-09-05', cents: 100, ext: 'u' });
  expect(await ids()).toEqual([lidl, bol, scan, hand, refunded, old]);
  for (const source of ['email', 'shop', 'scan', 'hand'] as const) expect(await ids({ source })).not.toContain(old);
});

test('a source filter with no adapter of its kind finds nothing, without an empty in ()', async () => {
  const { ids, raw } = await setup();
  const spy = jest.spyOn(descriptors, 'allDescriptors').mockReturnValue([]);
  const prepare = jest.spyOn(raw, 'prepare');
  try {
    expect(await ids({ source: 'email' })).toEqual([]);
    expect(await ids({ source: 'shop' })).toEqual([]);
    for (const [q] of prepare.mock.calls) expect(q).not.toMatch(/in \(\s*\)/i);
  } finally {
    spy.mockRestore();
    prepare.mockRestore();
  }
});

test('Mine, Shared and All: an unlinked receipt is Mine', async () => {
  const { db, rent, tx, add, ids, lidl, bol, scan, hand } = await setup();
  const t = await tx('2026-09-06', -100000, 'name:huur2', { category: 'wonen', commitmentId: rent });
  const shared = await add({ source: 'mail', merchant: 'Verhuurder', at: '2026-09-06', cents: 100000, ext: 's', txId: t });
  await db.insert(shareSplits).values({ kind: 'commitment', attachedId: rent, label: 'Huur', amountCents: 100000, payerId: 'me', mode: 'equal', since: '2026-01-01', cadence: 'monthly', dueDay: 24, categoryKey: 'wonen' });
  const of = (scope: Scope) => ids({ scope });
  expect(await of('shared')).toEqual([shared]);
  expect(await of('mine')).toEqual([lidl, bol, scan, hand]);
  expect(await of('all')).toEqual([lidl, bol, scan, hand, shared]);
});

test('a period includes both edge days, for a timestamp and for a plain date', async () => {
  const { add, ids } = await setup();
  const before = await add({ source: 'mail', merchant: 'x', at: '2026-08-31T23:59:59.999Z', cents: 1, ext: 'e0' });
  const fromDay = await add({ source: 'mail', merchant: 'x', at: '2026-09-01', cents: 1, ext: 'e1' });
  const fromTime = await add({ source: 'mail', merchant: 'x', at: '2026-09-01T00:00:00.000Z', cents: 1, ext: 'e2' });
  const toDay = await add({ source: 'mail', merchant: 'x', at: '2026-09-03', cents: 1, ext: 'e3' });
  const toTime = await add({ source: 'mail', merchant: 'x', at: '2026-09-03T23:59:59.999Z', cents: 1, ext: 'e4' });
  const afterDay = await add({ source: 'mail', merchant: 'x', at: '2026-09-04', cents: 1, ext: 'e5' });
  const got = await ids({ period: { from: '2026-09-01', to: '2026-09-03' } });
  expect(got).toEqual([toTime, toDay, fromTime, fromDay]);
  expect(got).not.toContain(before);
  expect(got).not.toContain(afterDay);
});

test('keyset paging never repeats or skips a row, with equal times and mixed forms, under filters', async () => {
  const { add, ids, paged } = await setup();
  const ats = ['2026-09-09', '2026-09-09', '2026-09-09T10:00:00.000Z', '2026-09-09T10:00:00.000Z', '2026-09-09T00:00:00.000Z', '2026-09-08', '2026-09-10'];
  for (const [i, at] of ats.entries()) await add({ source: 'mail', merchant: 'bol.com', at, cents: 1, ext: `p${i}` });
  for (const f of [{}, { source: 'email' }, { linked: false }, { search: 'bol' }, { scope: 'mine' }, { period: { from: '2026-09-09', to: '2026-09-09' } }] as Partial<ReceiptListFilter>[]) {
    const all = await ids(f);
    expect(all.length).toBeGreaterThan(1);
    for (const size of [1, 2, 3]) expect(await paged(size, f)).toEqual(all);
  }
});

test('a page holds at most 200 rows', async () => {
  const { db, add } = await setup();
  for (let i = 0; i < 201; i++) await add({ source: 'mail', merchant: 'x', at: '2026-01-01', cents: 1, ext: `m${i}` });
  expect(await listReceiptsPage(db, { limit: 1000 })).toHaveLength(200);
});

test('typed wildcards and backslashes are literal', async () => {
  const { add, ids } = await setup();
  expect(await ids({ search: '%' })).toEqual([]);
  expect(await ids({ search: '_' })).toEqual([]);
  const odd = await add({ source: 'mail', merchant: 'A\\B', at: '2026-01-02', cents: 1, ext: 'w1' });
  const pct = await add({ source: 'mail', merchant: 'x', at: '2026-01-01', cents: 1, ext: 'w2', items: ['Melk 100% _vol'] });
  expect(await ids({ search: '\\' })).toEqual([odd]);
  expect(await ids({ search: 'a\\b' })).toEqual([odd]);
  expect(await ids({ search: '%' })).toEqual([pct]);
  expect(await ids({ search: '_' })).toEqual([pct]);
});

test('every filter walks the purchase date index without sorting; lines are read by their receipt index', async () => {
  const { db, raw } = await setup();
  const filters: Partial<ReceiptListFilter>[] = [{}, { period: { from: '2026-09-01', to: '2026-09-30' } }, { source: 'email' }, { source: 'shop' }, { source: 'scan' }, { source: 'hand' },
    { linked: true }, { linked: false }, { search: 'melk' }, { scope: 'shared' }, { scope: 'mine' }, { after: { purchasedAt: '2026-09-09', id: 3 } }];
  for (const f of filters) {
    const prepare = jest.spyOn(raw, 'prepare');
    await listReceiptsPage(db, { limit: 20, ...f });
    expect(prepare.mock.calls).toHaveLength(1);
    const q = prepare.mock.calls[0][0];
    prepare.mockRestore();
    const plan = (raw.prepare(`explain query plan ${q}`).all(...Array((q.match(/\?/g) ?? []).length).fill(null)) as { detail: string }[]).map((d) => d.detail).join('\n');
    expect(plan).toMatch(/(SCAN|SEARCH) r USING INDEX receipts_purchased_at_idx/);
    expect(plan).not.toMatch(/TEMP B-TREE FOR (?!GROUP BY)/); // the household's few splits are added up by purchase (sharing/scope.ts); no row is sorted
    expect(plan).not.toMatch(/SCAN (i|t|receipt_items|transactions)\b/);
    expect(q).not.toMatch(/raw_source|raw_json(?! is (not )?null)/);
  }
});

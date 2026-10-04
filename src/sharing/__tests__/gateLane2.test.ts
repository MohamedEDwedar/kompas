import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { goals, shareLinks, shareOutbox, shareState, shoppingLists, subcategories, wishlist, tasks } from '@/data/schema';
import { setSetting, getSetting } from '@/data/repos/settings';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, createList, updateItem } from '@/data/repos/shopping';
import { addManualTask, updateTask } from '@/data/repos/tasks';
import { addWish, decideWish } from '@/data/repos/wishlist';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';
import { adapterFor } from '../adapters';
import { applyIncoming } from '../incoming';
import { sharedMarker } from '../markers';
import { recordLocalChange } from '../record';
import type { ChangeRecord, SharedType } from '../records';
import { addMember, clearHousehold, createHouseholdRow, linkFor, setPrivate, setSharedType } from '../repo';
import { encodeHlc } from '../hlc';
import { backfillStep } from '../backfill';

const deleted: string[] = [];
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ delete: async (k: string) => { deleted.push(k); } }) }));
beforeEach(() => { deleted.length = 0; });

const NOW = new Date('2026-10-04T10:00:00.000Z');
const SID = (n: number) => String(n).padStart(32, '0');
const week = { name: 'Week', rhythm: 'week' as const, startsOn: '2026-09-28', endsOn: '2026-10-04', stores: [] as string[] };

async function phone() {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: 'a'.repeat(32), now: NOW });
  await addMember(t.db, { id: 'a'.repeat(32), name: 'Me', color: 'brand', publicKey: 'AAAA', joinedAt: NOW.toISOString() });
  return t;
}
type Db = Awaited<ReturnType<typeof phone>>['db'];
/** The switch stored WITHOUT the backfill: the state of a phone that switched a type on before this fix. */
const switchOnly = (db: Db, ...types: SharedType[]) => setSetting(db, 'share.types', types);
const out = async (db: Db): Promise<ChangeRecord[]> => (await db.select().from(shareOutbox)).map((r) => JSON.parse(r.record));
const fieldsOf = (rs: ChangeRecord[], type: SharedType) => rs.filter((r) => r.entity.type === type).map((r) => r.field);
const rec = (type: SharedType, shareId: string, field: string, value: unknown, wall: number, author = 'b'.repeat(32)): ChangeRecord =>
  ({ id: `r${Math.random()}`, entity: { type, shareId }, field, value, hlc: { wall, counter: 0, member: author }, author, keyGen: 1 });

describe('R-A: an edit of a row that was never sent is sent whole', () => {
  test('a wish that existed before the switch: decideWish emits _created and the label', async () => {
    const { db } = await phone();
    const id = await addWish(db, { label: 'Bike', amountCents: 40000 }, NOW);
    await switchOnly(db, 'wish');
    await decideWish(db, id, 'bought', NOW);
    expect(fieldsOf(await out(db), 'wish')).toEqual(expect.arrayContaining(['_created', 'label', 'amountCents', 'status', 'decidedAt']));
  });

  test('a ticked item of a list never sent: the list goes first, the item carries listShareId', async () => {
    const { db } = await phone();
    const list = await createList(db, week, NOW);
    const item = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
    await switchOnly(db, 'list');
    await updateItem(db, item, { checked: 1, checkedAt: NOW.toISOString() }, NOW);
    const rs = await out(db);
    const listId = rs.find((r) => r.entity.type === 'list' && r.field === '_created')!.entity.shareId;
    expect(rs.findIndex((r) => r.entity.type === 'list' && r.field === '_created')).toBeLessThan(rs.findIndex((r) => r.entity.type === 'listItem'));
    expect(rs.find((r) => r.entity.type === 'listItem' && r.field === 'listShareId')!.value).toBe(listId);
    expect(fieldsOf(rs, 'listItem')).toEqual(expect.arrayContaining(['_created', 'text', 'checked']));
  });

  test('switching on sends every non-private existing row once (lists with their items, wishes, goals, to-dos); private ones never', async () => {
    const { db } = await phone();
    const l1 = await createList(db, week, NOW);
    const l2 = await createList(db, { ...week, name: 'Secret' }, NOW);
    await addItem(db, { listId: l1, text: 'melk', productId: null, origin: 'typed' }, NOW);
    await addItem(db, { listId: l1, text: 'brood', productId: null, origin: 'typed' }, NOW);
    await addItem(db, { listId: l2, text: 'cadeau', productId: null, origin: 'typed' }, NOW);
    await setPrivate(db, 'list', l2, true);
    await addWish(db, { label: 'Bike', amountCents: 100 }, NOW);
    const w2 = await addWish(db, { label: 'Private wish', amountCents: 100 }, NOW);
    await setPrivate(db, 'wish', w2, true);
    await db.insert(goals).values({ label: 'Holiday', targetCents: 1000, monthlyContributionCents: 100 });
    await addManualTask(db, { kind: 'action', title: 'Call' }, NOW);
    for (const t of ['list', 'wish', 'goal', 'task'] as const) await setSharedType(db, t, true);
    expect(await out(db)).toHaveLength(0); // the tap sends nothing
    while (await backfillStep(db, NOW, 100)) { /* a chunk per sync */ }
    const rs = await out(db);
    const created = (type: SharedType) => rs.filter((r) => r.entity.type === type && r.field === '_created').length;
    expect([created('list'), created('listItem'), created('wish'), created('goal'), created('task')]).toEqual([1, 2, 1, 1, 1]);
    expect(rs.filter((r) => r.field === 'label' && r.value === 'Private wish')).toHaveLength(0);
    expect(rs.filter((r) => r.field === 'text' && r.value === 'cadeau')).toHaveLength(0);
    // switching off and on again does not resend
    const n = rs.length;
    await setSharedType(db, 'wish', false); await setSharedType(db, 'wish', true);
    await backfillStep(db, NOW, 100);
    expect((await out(db)).length).toBe(n);
  });

  test('a mail to-do is never backfilled', async () => {
    const { db } = await phone();
    await db.insert(tasks).values({ source: 'mail', kind: 'action', title: 'Pay', sender: 'x@y.nl', confidence: 1, createdAt: NOW.toISOString() });
    await setSharedType(db, 'task', true);
    await backfillStep(db, NOW, 100);
    expect(await out(db)).toHaveLength(0);
  });

  test('switching on is O(1) statements however many rows exist', async () => {
    const count = async (rows: number) => {
      const { db, raw } = await phone();
      for (let i = 0; i < rows; i++) await addWish(db, { label: `w${i}`, amountCents: 1 }, NOW);
      let n = 0;
      const orig = raw.prepare.bind(raw);
      (raw as any).prepare = (s: string) => { n++; return orig(s); };
      await setSharedType(db, 'wish', true);
      return n;
    };
    expect(await count(50)).toBe(await count(0));
  });

  test('backfillStep with budget 2 over 5 wishes takes 3 calls and every wish is created once; the marker is gone after', async () => {
    const { db } = await phone();
    for (let i = 0; i < 5; i++) await addWish(db, { label: `w${i}`, amountCents: 1 }, NOW);
    await setSharedType(db, 'wish', true);
    expect([await backfillStep(db, NOW, 2), await backfillStep(db, NOW, 2), await backfillStep(db, NOW, 2)]).toEqual([2, 2, 1]);
    expect(await getSetting(db, 'share.backfill.wish')).toBeNull();
    expect(await backfillStep(db, NOW, 2)).toBe(0);
    const created = (await out(db)).filter((r) => r.field === '_created');
    expect(new Set(created.map((r) => r.entity.shareId)).size).toBe(5);
    expect(created).toHaveLength(5);
  });

  test('a wish edited mid-backfill is not sent twice; a private wish is skipped; switching off clears the marker', async () => {
    const { db } = await phone();
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) ids.push(await addWish(db, { label: `w${i}`, amountCents: 1 }, NOW));
    await setPrivate(db, 'wish', ids[4], true);
    await setSharedType(db, 'wish', true);
    await backfillStep(db, NOW, 2);
    await decideWish(db, ids[3], 'bought', NOW); // edited before its turn: the edit sends the whole row
    while (await backfillStep(db, NOW, 2)) { /* drain */ }
    const created = (await out(db)).filter((r) => r.field === '_created');
    expect(created).toHaveLength(4);
    expect(new Set(created.map((r) => r.entity.shareId)).size).toBe(4);
    await setSharedType(db, 'goal', true);
    expect(await getSetting(db, 'share.backfill.goal')).toEqual({ afterId: 0 });
    await setSharedType(db, 'goal', false);
    expect(await getSetting(db, 'share.backfill.goal')).toBeNull();
  });

  test('no household: a write costs the household lookup only', async () => {
    const t = makeTestDb();
    const seen: string[] = [];
    const orig = t.raw.prepare.bind(t.raw);
    (t.raw as any).prepare = (s: string) => { seen.push(s); return orig(s); };
    await recordLocalChange(t.db, 'wish', 1, { status: 'bought' }, NOW);
    expect(seen).toHaveLength(1);
  });
});

describe('C5/S19: reading never links', () => {
  test('reading an item leaves its list unlinked; addItem then sends the list first', async () => {
    const { db } = await phone();
    const list = await createList(db, week, NOW);
    const item = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
    await switchOnly(db, 'list');
    await adapterFor('listItem')!.read(db, item);
    expect(await db.select().from(shareLinks)).toHaveLength(0);
    await addItem(db, { listId: list, text: 'brood', productId: null, origin: 'typed' }, NOW);
    expect(fieldsOf(await out(db), 'list')).toContain('_created');
  });
});

test('C6: a clock that ran ahead is not stamped forward for ever', async () => {
  const { db } = await phone();
  await switchOnly(db, 'wish');
  const id = await addWish(db, { label: 'Bike', amountCents: 1 }, NOW);
  const ahead = { wall: NOW.getTime() + 3 * 86_400_000, counter: 0, member: 'a'.repeat(32) };
  await db.update(shareState).set({ hlc: encodeHlc(ahead) });
  await decideWish(db, id, 'dropped', NOW);
  const walls = (await out(db)).map((r) => r.hlc.wall);
  expect(Math.max(...walls)).toBeLessThanOrEqual(NOW.getTime() + 1000);
  const state = (await db.select().from(shareState))[0].hlc;
  expect(Number(state.slice(0, 13))).toBeLessThanOrEqual(NOW.getTime() + 1000);
});

test('C8: un-ticking an item shows "changed", ticking shows "ticked"', async () => {
  const { db } = await phone();
  await setSharedType(db, 'list', true);
  const list = await createList(db, week, NOW);
  const item = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
  const later = new Date(NOW.getTime() + 60_000);
  await updateItem(db, item, { checked: 1, checkedAt: later.toISOString() }, later);
  expect((await sharedMarker(db, 'listItem', item)).kind).toBe('ticked');
  const later2 = new Date(NOW.getTime() + 120_000);
  await updateItem(db, item, { checked: 0, checkedAt: null }, later2);
  expect((await sharedMarker(db, 'listItem', item)).kind).toBe('changed');
});

describe('incoming', () => {
  async function recv() {
    const t = await phone();
    for (const ty of ['list', 'wish', 'goal', 'task'] as const) await setSharedType(t.db, ty, true);
    return t;
  }

  test('C9: an item edit with no listShareId and no local row is dropped, not parked', async () => {
    const { db } = await recv();
    await applyIncoming(db, [rec('listItem', SID(5), 'checked', true, NOW.getTime() - 5)], NOW);
    expect(await getSetting(db, 'share.deferred')).toBeNull();
  });

  test('C10/S14: bad clocks and member ids are refused', async () => {
    const { db } = await recv();
    const good = rec('wish', SID(1), 'label', 'x', NOW.getTime() - 5);
    const bad = [
      { ...good, entity: { type: 'wish', shareId: SID(2) }, hlc: { wall: NOW.getTime() - 5, counter: 123456, member: 'b'.repeat(32) } },
      { ...good, entity: { type: 'wish', shareId: SID(3) }, hlc: { wall: 1.5, counter: 0, member: 'b'.repeat(32) } },
      { ...good, entity: { type: 'wish', shareId: SID(4) }, hlc: { wall: -1, counter: 0, member: 'b'.repeat(32) } },
      { ...good, entity: { type: 'wish', shareId: SID(6) }, hlc: { wall: NOW.getTime() - 5, counter: 0, member: 'x|y' } },
    ] as ChangeRecord[];
    await applyIncoming(db, [...bad, good], NOW);
    expect((await db.select().from(wishlist)).map((w) => w.shareId)).toEqual([SID(1)]);
  });

  test('S12: numbers, enums and lengths are validated by the goal, task and list adapters', async () => {
    const { db } = await recv();
    const t = NOW.getTime() - 5;
    await applyIncoming(db, [
      rec('goal', SID(10), '_created', true, t), rec('goal', SID(10), 'label', 'Trip', t), rec('goal', SID(10), 'targetCents', 'abc', t), rec('goal', SID(10), 'monthlyContributionCents', 1.5, t),
      rec('task', SID(11), '_created', true, t), rec('task', SID(11), 'title', 'Call', t), rec('task', SID(11), 'kind', 'x', t), rec('task', SID(11), 'status', 'zzz', t),
      rec('list', SID(12), '_created', true, t), rec('list', SID(12), 'name', 'L'.repeat(500), t), rec('list', SID(12), 'rhythm', 'hourly', t), rec('list', SID(12), 'status', 'nope', t),
    ], NOW);
    const g = (await db.select().from(goals))[0];
    expect([g.label, g.targetCents, g.monthlyContributionCents]).toEqual(['Trip', 0, 0]);
    const tk = (await db.select().from(tasks))[0];
    expect([tk.kind, tk.status]).toEqual(['action', 'open']);
    const l = (await db.select().from(shoppingLists))[0];
    expect([l.name.length <= 200, l.rhythm, l.status]).toEqual([true, 'once', 'open']);
  });

  test('S15: a record cannot take over a share id that is linked under another type', async () => {
    const { db } = await recv();
    const t = NOW.getTime() - 5;
    await applyIncoming(db, [rec('list', SID(20), '_created', true, t), rec('list', SID(20), 'name', 'Mine', t)], NOW);
    await applyIncoming(db, [rec('wish', SID(20), '_created', true, t + 1), rec('wish', SID(20), 'label', 'Evil', t + 1)], NOW);
    expect(await db.select().from(wishlist)).toHaveLength(0);
    expect((await db.select().from(shareLinks)).filter((l) => l.entityType === 'list' && l.shareId === SID(20))).toHaveLength(1);
    expect(await db.select().from(shoppingLists)).toHaveLength(1);
  });
});

test('R-I/S7/U4: clearHousehold nulls every share_id and deletes the carrier tokens', async () => {
  const { db } = await phone();
  await setSharedType(db, 'wish', true);
  const id = await addWish(db, { label: 'Bike', amountCents: 1 }, NOW);
  await db.update(wishlist).set({ shareId: SID(1) });
  await clearHousehold(db);
  expect((await db.select().from(wishlist).where(eq(wishlist.id, id)))[0].shareId).toBeNull();
  expect(deleted).toEqual(expect.arrayContaining(['share.token.drive', 'share.token.onedrive']));
});

test('A7: a forbidden field in a to-do change throws, it is not dropped quietly', async () => {
  const { db } = await phone();
  await setSharedType(db, 'task', true);
  const id = await addManualTask(db, { kind: 'action', title: 'Call' }, NOW);
  await expect(updateTask(db, id, { sender: 'x@y.nl' } as never, NOW)).rejects.toThrow(/sender/);
});

test('S18: two edits of one field leave one outbox row for it', async () => {
  const { db } = await phone();
  await setSharedType(db, 'wish', true);
  const id = await addWish(db, { label: 'Bike', amountCents: 1 }, NOW);
  await recordLocalChange(db, 'wish', id, { label: 'Bike 2' }, NOW);
  await recordLocalChange(db, 'wish', id, { label: 'Bike 3' }, NOW);
  const labels = (await out(db)).filter((r) => r.field === 'label');
  expect(labels.map((r) => r.value)).toEqual(['Bike 3']);
});

test('A9: a member id containing "|" cannot garble the marker', async () => {
  const { db } = await phone();
  await setSharedType(db, 'list', true);
  const list = await createList(db, week, NOW);
  const item = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
  await updateItem(db, item, { checked: 1, checkedAt: NOW.toISOString() }, NOW);
  const shareId = await linkFor(db, 'listItem', item, NOW);
  await db.run(sql`update share_fields set hlc = ${encodeHlc({ wall: NOW.getTime() + 60_000, counter: 0, member: 'q|r' })} where share_id = ${shareId} and field = 'checked'`);
  const m = await sharedMarker(db, 'listItem', item);
  expect(m.kind).toBe('ticked');
  expect(m.last?.at).toBe(new Date(NOW.getTime() + 60_000).toISOString());
});

test('S10: a 40-item receipt tick-off records the ticks in a bounded number of statements', async () => {
  const { db, raw } = await phone();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories);
  await setSharedType(db, 'list', true);
  const list = await createList(db, week, NOW);
  const lines = [];
  for (let i = 0; i < 40; i++) {
    const p = await upsertProduct(db, `Product ${i}`, sub.id, 'pc');
    await addItem(db, { listId: list, text: `p${i}`, productId: p, origin: 'typed' }, NOW);
    lines.push({ name: `P${i}`, qty: 1, unitPriceCents: null, lineTotalCents: 100, discountCents: 0, productId: p });
  }
  const r = await insertReceipt(db, { source: 'lidl', merchant: 'Lidl', store: null, purchasedAt: '2026-10-03T10:00:00Z', totalCents: 4000, imagePath: null, rawJson: null, status: 'parsed' }, lines.map(({ productId, ...l }) => l));
  for (const [n, l] of lines.entries()) await db.run(sql`update receipt_items set product_id = ${l.productId} where id = ${r.itemIds[n]}`);
  const seen: string[] = [];
  const orig = raw.prepare.bind(raw);
  (raw as any).prepare = (s: string) => { seen.push(s); return orig(s); };
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(40);
  // eslint-disable-next-line no-console
  console.log(`S10 statements for 40 ticks: ${seen.length}`);
  expect(seen.length).toBeLessThanOrEqual(160); // was 524 with the per-item path
  const ticked = (await out(db)).filter((x) => x.entity.type === 'listItem' && x.field === 'checked');
  expect(ticked).toHaveLength(40);
});

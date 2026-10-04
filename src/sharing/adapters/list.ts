import { and, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { products, shareLinks, shoppingItems, shoppingLists, shoppingWordLinks } from '@/data/schema';
import { nameNorm } from '@/normalise/item';
import { linkFor, localIdOf } from '../repo';
import type { Adapter } from './index';

const AREA = 'lists' as const;
const asNum = (v: unknown, d: number): number => (typeof v === 'number' ? v : d);
const asStr = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const flag = (v: unknown): number => (v === true || v === 1 ? 1 : 0);
const pick = (f: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => k in f).map((k) => [k, f[k]]));

/** Binds a received share id to its new local row (a stale link to a deleted row is replaced). */
async function link(db: Db, type: 'list' | 'listItem', localId: number, shareId: string): Promise<void> {
  await db.delete(shareLinks).where(eq(shareLinks.shareId, shareId));
  await db.insert(shareLinks).values({ entityType: type, localId, shareId });
}

/** A received list's items point at this local list; the list must have arrived first. */
export class MissingParentError extends Error {
  constructor() { super('share: item arrived before its list'); this.name = 'MissingParentError'; }
}

export const listAdapter: Adapter = {
  type: 'list',
  read: async (db, id) => {
    const r = (await db.select().from(shoppingLists).where(eq(shoppingLists.id, id)))[0];
    if (!r) return null;
    const { name, rhythm, startsOn, endsOn, status, chosenPlan, shoppingDay } = r; // never `stores`
    return { name, rhythm, startsOn, endsOn, status, chosenPlan, shoppingDay };
  },
  isPrivate: async (db, id) => ((await db.select({ p: shoppingLists.private }).from(shoppingLists).where(eq(shoppingLists.id, id)))[0]?.p ?? 0) === 1,
  async apply(db, shareId, f, ctx) {
    const set = {
      ...pick(f, ['name', 'rhythm', 'startsOn', 'endsOn', 'status', 'chosenPlan', 'shoppingDay']),
      ...(f.status === 'open' ? { closedAt: null } : f.status ? { closedAt: ctx.now.toISOString() } : {}),
      updatedAt: ctx.now.toISOString(),
    } as Partial<typeof shoppingLists.$inferInsert>;
    const have = await localIdOf(db, 'list', shareId);
    if (have != null && (await db.select({ id: shoppingLists.id }).from(shoppingLists).where(eq(shoppingLists.id, have)))[0]) {
      await db.update(shoppingLists).set(set).where(eq(shoppingLists.id, have));
      return { localId: have, area: AREA };
    }
    const day = ctx.now.toISOString().slice(0, 10);
    const [row] = await db.insert(shoppingLists).values({ name: 'List', rhythm: 'once', startsOn: day, endsOn: day, stores: '[]', createdAt: ctx.now.toISOString(), ...set, updatedAt: ctx.now.toISOString() }).returning({ id: shoppingLists.id });
    await link(db, 'list', row.id, shareId);
    return { localId: row.id, area: AREA };
  },
  async remove(db, id) {
    const items = await db.select({ id: shoppingItems.id }).from(shoppingItems).where(eq(shoppingItems.listId, id));
    for (const i of items) await db.delete(shareLinks).where(and(eq(shareLinks.entityType, 'listItem'), eq(shareLinks.localId, i.id)));
    await db.delete(shoppingItems).where(eq(shoppingItems.listId, id));
    await db.delete(shoppingLists).where(eq(shoppingLists.id, id));
    return { area: AREA };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: shoppingLists.id }).from(shoppingLists).where(eq(shoppingLists.private, 0))) yield r.id;
  },
};

/** The local product for a shared name: the word link first, then the exact canonical name, else null (free text). */
async function productFor(db: Db, text: string, productName: string | null): Promise<number | null> {
  const w = (await db.select({ p: shoppingWordLinks.productId }).from(shoppingWordLinks).where(eq(shoppingWordLinks.wordNorm, nameNorm(text))))[0];
  if (w) return w.p;
  if (!productName) return null;
  return (await db.select({ id: products.id }).from(products).where(eq(products.canonicalName, productName)))[0]?.id ?? null;
}

export const listItemAdapter: Adapter = {
  type: 'listItem',
  read: async (db, id) => {
    const r = (await db.select({ i: shoppingItems, name: products.canonicalName }).from(shoppingItems).leftJoin(products, eq(products.id, shoppingItems.productId)).where(eq(shoppingItems.id, id)))[0];
    if (!r) return null;
    const { text, qty, unit, always, checked, checkedAt, origin, sort } = r.i;
    return { listShareId: await linkFor(db, 'list', r.i.listId, new Date()), text, productName: r.name ?? null, qty, unit, always, checked, checkedAt, origin, sort };
  },
  // The parent's flag covers its items.
  isPrivate: async (db, id) => {
    const r = (await db.select({ p: shoppingItems.private, lp: shoppingLists.private }).from(shoppingItems).innerJoin(shoppingLists, eq(shoppingLists.id, shoppingItems.listId)).where(eq(shoppingItems.id, id)))[0];
    return !!r && (r.p === 1 || r.lp === 1);
  },
  async apply(db, shareId, f, ctx) {
    const have = await localIdOf(db, 'listItem', shareId);
    const cur = have != null ? (await db.select().from(shoppingItems).where(eq(shoppingItems.id, have)))[0] : undefined;
    const set: Partial<typeof shoppingItems.$inferInsert> = { updatedAt: ctx.now.toISOString() };
    if ('text' in f) set.text = String(f.text ?? '');
    if ('qty' in f) set.qty = asNum(f.qty, 1);
    if ('unit' in f) set.unit = f.unit === 'pc' || f.unit === 'kg' || f.unit === 'l' ? f.unit : null;
    if ('always' in f) set.always = flag(f.always);
    if ('checked' in f) set.checked = flag(f.checked);
    if ('checkedAt' in f) set.checkedAt = asStr(f.checkedAt);
    if ('origin' in f && ['typed', 'suggested', 'carried', 'always'].includes(String(f.origin))) set.origin = f.origin as 'typed';
    if ('sort' in f) set.sort = asNum(f.sort, 0);
    if ('text' in f || 'productName' in f) set.productId = await productFor(db, set.text ?? cur?.text ?? '', asStr(f.productName) ?? null);
    if (cur) {
      await db.update(shoppingItems).set(set).where(eq(shoppingItems.id, cur.id));
      return { localId: cur.id, area: AREA };
    }
    const listId = typeof f.listShareId === 'string' ? await localIdOf(db, 'list', f.listShareId) : null;
    if (listId == null) throw new MissingParentError();
    const [row] = await db.insert(shoppingItems).values({ text: '', origin: 'typed', ...set, listId, updatedAt: ctx.now.toISOString() }).returning({ id: shoppingItems.id });
    await link(db, 'listItem', row.id, shareId);
    return { localId: row.id, area: AREA };
  },
  async remove(db, id) {
    await db.delete(shoppingItems).where(eq(shoppingItems.id, id));
    return { area: AREA };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: shoppingItems.id }).from(shoppingItems).innerJoin(shoppingLists, eq(shoppingLists.id, shoppingItems.listId)).where(and(eq(shoppingItems.private, 0), eq(shoppingLists.private, 0)))) yield r.id;
  },
};

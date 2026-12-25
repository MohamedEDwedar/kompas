import { and, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { forgetList } from '@/data/repos/settings';
import { products, shareLinks, shoppingItems, shoppingLists, shoppingWordLinks } from '@/data/schema';
import { nameNorm } from '@/normalise/item';
import { bindLink, localIdOf } from '../repo';
import type { Adapter } from './index';
import { amsterdamDay } from '@/lib/dateMath';

const AREA = 'lists' as const;
const MAX_TEXT = 200;
const asNum = (v: unknown, d: number): number => (typeof v === 'number' && Number.isSafeInteger(v) ? v : d);
const asStr = (v: unknown): string | null => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : null);
const flag = (v: unknown): number => (v === true || v === 1 ? 1 : 0);
const oneOf = <T extends string>(v: unknown, ok: readonly T[]): T | undefined => (ok.includes(v as T) ? (v as T) : undefined);
const RHYTHMS = ['day', 'week', 'month', 'once'] as const;
const STATUSES = ['open', 'done', 'expired'] as const;
const PLANS = ['per_item', 'one_store', 'two_stores'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayText = (v: unknown): string | undefined => (typeof v === 'string' && DAY.test(v) ? v : undefined);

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
    const set: Partial<typeof shoppingLists.$inferInsert> = { updatedAt: ctx.now.toISOString() };
    if (asStr(f.name) !== null) set.name = asStr(f.name)!;
    if (oneOf(f.rhythm, RHYTHMS)) set.rhythm = oneOf(f.rhythm, RHYTHMS)!;
    if (dayText(f.startsOn)) set.startsOn = dayText(f.startsOn)!;
    if (dayText(f.endsOn)) set.endsOn = dayText(f.endsOn)!;
    const status = oneOf(f.status, STATUSES);
    if (status) { set.status = status; set.closedAt = status === 'open' ? null : ctx.now.toISOString(); }
    if ('chosenPlan' in f) set.chosenPlan = oneOf(f.chosenPlan, PLANS) ?? null;
    if ('shoppingDay' in f) set.shoppingDay = dayText(f.shoppingDay) ?? null;
    const have = await localIdOf(db, 'list', shareId);
    if (have != null && (await db.select({ id: shoppingLists.id }).from(shoppingLists).where(eq(shoppingLists.id, have)))[0]) {
      await db.update(shoppingLists).set(set).where(eq(shoppingLists.id, have));
      if (status && status !== 'open') await forgetList(db, have);
      return { localId: have, area: AREA };
    }
    const day = amsterdamDay(ctx.now);
    const [row] = await db.insert(shoppingLists).values({ name: 'List', rhythm: 'once', startsOn: day, endsOn: day, stores: '[]', createdAt: ctx.now.toISOString(), ...set, updatedAt: ctx.now.toISOString() }).returning({ id: shoppingLists.id });
    await bindLink(db, 'list', row.id, shareId);
    return { localId: row.id, area: AREA };
  },
  async remove(db, id) {
    const items = await db.select({ id: shoppingItems.id }).from(shoppingItems).where(eq(shoppingItems.listId, id));
    for (const i of items) await db.delete(shareLinks).where(and(eq(shareLinks.entityType, 'listItem'), eq(shareLinks.localId, i.id)));
    await db.delete(shoppingItems).where(eq(shoppingItems.listId, id));
    await db.delete(shoppingLists).where(eq(shoppingLists.id, id));
    await forgetList(db, id);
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
    // The list's existing link only: reading a row never links it (recordLocalChange sends the list first, which creates the link).
    const r = (await db.select({ i: shoppingItems, name: products.canonicalName, listShareId: shareLinks.shareId }).from(shoppingItems)
      .leftJoin(products, eq(products.id, shoppingItems.productId))
      .leftJoin(shareLinks, and(eq(shareLinks.entityType, 'list'), eq(shareLinks.localId, shoppingItems.listId)))
      .where(eq(shoppingItems.id, id)))[0];
    if (!r) return null;
    const { text, qty, unit, always, checked, checkedAt, origin, sort } = r.i;
    return { listShareId: r.listShareId ?? null, text, productName: r.name ?? null, qty, unit, always, checked, checkedAt, origin, sort };
  },
  parentOf: async (db, id) => {
    const r = (await db.select({ l: shoppingItems.listId }).from(shoppingItems).where(eq(shoppingItems.id, id)))[0];
    return r ? { type: 'list', localId: r.l } : null;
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
    if ('text' in f) set.text = asStr(f.text) ?? '';
    if ('qty' in f) set.qty = typeof f.qty === 'number' && Number.isFinite(f.qty) && f.qty > 0 && f.qty < 1e6 ? f.qty : 1;
    if ('unit' in f) set.unit = f.unit === 'pc' || f.unit === 'kg' || f.unit === 'l' ? f.unit : null;
    if ('always' in f) set.always = flag(f.always);
    if ('checked' in f) set.checked = flag(f.checked);
    if ('checkedAt' in f) set.checkedAt = asStr(f.checkedAt);
    if ('origin' in f && ['typed', 'suggested', 'carried', 'always'].includes(String(f.origin))) set.origin = f.origin as 'typed';
    if ('sort' in f) set.sort = asNum(f.sort, 0);
    if ('text' in f || 'productName' in f) set.productId = await productFor(db, set.text ?? cur?.text ?? '', asStr(f.productName));
    if (cur) {
      await db.update(shoppingItems).set(set).where(eq(shoppingItems.id, cur.id));
      return { localId: cur.id, area: AREA };
    }
    const listId = typeof f.listShareId === 'string' ? await localIdOf(db, 'list', f.listShareId) : null;
    if (listId == null) throw new MissingParentError();
    const [row] = await db.insert(shoppingItems).values({ text: '', origin: 'typed', ...set, listId, updatedAt: ctx.now.toISOString() }).returning({ id: shoppingItems.id });
    await bindLink(db, 'listItem', row.id, shareId);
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

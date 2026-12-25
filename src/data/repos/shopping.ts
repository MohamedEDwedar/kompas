import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../db';
import type { RhythmInput } from '@/engine/shopping';
import { deleteSetting, forgetList, getSetting, getSettings, listCheckKey, plannedDaysKey, setSetting } from './settings';
import { chainOf } from './products';
import { recordLocalChange } from '@/sharing/record';
import { onlyShareable } from '@/sharing/shareable';
import type { SharedType } from '@/sharing/records';
import { categories, priceQuotes, priceVerdicts, products, shoppingItems, shoppingLists, shoppingWordLinks, subcategories } from '../schema';

// Shopping lists (spec: shopping list). Every write takes `now` and sets updatedAt (sharing syncs by it).
export type { Rhythm } from '@/engine/shopping';
import type { Rhythm } from '@/engine/shopping';
export type ListRow = typeof shoppingLists.$inferSelect;
export type ItemRow = typeof shoppingItems.$inferSelect;
export type QuoteRow = typeof priceQuotes.$inferSelect;
/** A list row with its `stores` column (JSON text) parsed. */
export type List = ListRow & { storeKeys: string[] };

/** Records a shared change; an edit touching nothing shareable (a planned price, a receipt link) costs no query. */
async function share(db: Db, type: SharedType, id: number, change: Record<string, unknown> | 'created' | 'deleted', now: Date): Promise<void> {
  if (typeof change === 'object' && !Object.keys(onlyShareable(type, change)).length) return;
  await recordLocalChange(db, type, id, change, now);
}

const toList = (r: ListRow): List => ({ ...r, storeKeys: JSON.parse(r.stores) as string[] });

/** `private` is written with the row: "created" is recorded for the household in the same call, so a switch set afterwards would come too late. */
export async function createList(db: Db, l: { name: string; rhythm: Rhythm; startsOn: string; endsOn: string; stores: string[]; shoppingDay?: string | null; private?: boolean }, now: Date): Promise<number> {
  const at = now.toISOString();
  const [row] = await db.insert(shoppingLists).values({ name: l.name, rhythm: l.rhythm, startsOn: l.startsOn, endsOn: l.endsOn, stores: JSON.stringify(l.stores), shoppingDay: l.shoppingDay ?? null, private: l.private ? 1 : 0, createdAt: at, updatedAt: at }).returning({ id: shoppingLists.id });
  await share(db, 'list', row.id, 'created', now);
  return row.id;
}

export async function getList(db: Db, id: number): Promise<List | null> {
  const [r] = await db.select().from(shoppingLists).where(eq(shoppingLists.id, id));
  return r ? toList(r) : null;
}

export async function openLists(db: Db): Promise<List[]> {
  return (await db.select().from(shoppingLists).where(eq(shoppingLists.status, 'open')).orderBy(asc(shoppingLists.endsOn), asc(shoppingLists.id))).map(toList);
}

/** Done and expired lists, newest closed first; `next` is the cursor for the page after this one (null at the end). */
export async function closedLists(db: Db, page: { before?: { closedAt: string; id: number } | null; limit: number }): Promise<{ rows: List[]; next: { closedAt: string; id: number } | null }> {
  const closed = sql`${shoppingLists.status} <> 'open'`;
  const b = page.before;
  const where = b ? and(closed, or(lt(shoppingLists.closedAt, b.closedAt), and(eq(shoppingLists.closedAt, b.closedAt), lt(shoppingLists.id, b.id)))) : closed;
  const found = await db.select().from(shoppingLists).where(where).orderBy(desc(shoppingLists.closedAt), desc(shoppingLists.id)).limit(page.limit + 1);
  const rows = found.slice(0, page.limit).map(toList);
  const last = rows[rows.length - 1];
  return { rows, next: found.length > page.limit && last ? { closedAt: last.closedAt!, id: last.id } : null };
}

export async function closeList(db: Db, id: number, status: 'done' | 'expired', now: Date): Promise<void> {
  const at = now.toISOString();
  await db.update(shoppingLists).set({ status, closedAt: at, updatedAt: at }).where(eq(shoppingLists.id, id));
  await forgetList(db, id);
  await share(db, 'list', id, { status }, now);
}

export async function updateList(db: Db, id: number, patch: Partial<Pick<ListRow, 'name' | 'rhythm' | 'chosenPlan' | 'shoppingDay' | 'endsOn'>> & { stores?: string[] }, now: Date): Promise<void> {
  const { stores, ...rest } = patch;
  await db.update(shoppingLists).set({ ...rest, ...(stores ? { stores: JSON.stringify(stores) } : {}), updatedAt: now.toISOString() }).where(eq(shoppingLists.id, id));
  await share(db, 'list', id, rest, now); // `stores` is chosen per phone and never travels
}

export async function listItems(db: Db, listId: number): Promise<ItemRow[]> {
  return db.select().from(shoppingItems).where(eq(shoppingItems.listId, listId)).orderBy(asc(shoppingItems.sort), asc(shoppingItems.id));
}

interface ListProgress { listId: number; total: number; done: number; plannedCents: number | null; paidCents: number | null; /** What each item asks for, a line per item (listSig). */ items: string }
/** The items of several lists in one grouped statement: how many, how many ticked, the planned and the paid sums (null when no item has one). */
export async function listProgress(db: Db, ids: number[]): Promise<ListProgress[]> {
  if (!ids.length) return [];
  return db.select({
    listId: shoppingItems.listId,
    total: sql<number>`count(*)`,
    done: sql<number>`coalesce(sum(${shoppingItems.checked}), 0)`,
    plannedCents: sql<number | null>`sum(${shoppingItems.plannedCents})`,
    paidCents: sql<number | null>`sum(${shoppingItems.paidCents})`,
    items: sql<string>`group_concat(${shoppingItems.id} || ':' || coalesce('p' || ${shoppingItems.productId}, 't' || ${shoppingItems.text}) || ':' || ${shoppingItems.qty} || ':' || coalesce(${shoppingItems.unit}, ''), char(10))`,
  }).from(shoppingItems).where(inArray(shoppingItems.listId, ids)).groupBy(shoppingItems.listId);
}

/** `private` is written with the row, as createList does. */
export async function addItem(db: Db, i: { listId: number; text: string; productId: number | null; qty?: number; unit?: 'pc' | 'kg' | 'l' | null; origin: ItemRow['origin']; always?: boolean; private?: boolean }, now: Date): Promise<number> {
  const [row] = await db.insert(shoppingItems).values({ listId: i.listId, text: i.text, productId: i.productId, qty: i.qty ?? 1, unit: i.unit ?? null, origin: i.origin, always: i.always ? 1 : 0, private: i.private ? 1 : 0, updatedAt: now.toISOString() }).returning({ id: shoppingItems.id });
  await share(db, 'listItem', row.id, 'created', now); // recordLocalChange sends the list first when no phone has it yet
  return row.id;
}

export async function updateItem(db: Db, id: number, patch: Partial<Omit<ItemRow, 'id' | 'listId' | 'shareId'>>, now: Date): Promise<void> {
  await db.update(shoppingItems).set({ ...patch, updatedAt: now.toISOString() }).where(eq(shoppingItems.id, id));
  const { productId, ...rest } = patch;
  const name = productId === undefined ? {} : { productName: productId == null ? null : (await db.select({ n: products.canonicalName }).from(products).where(eq(products.id, productId)))[0]?.n ?? null };
  await share(db, 'listItem', id, { ...rest, ...name }, now);
}

/** The list and its items (a list the owner deletes from its settings). Tombstones first, while the links and the flags are readable. */
export async function deleteList(db: Db, id: number, now: Date = new Date()): Promise<void> {
  for (const i of await db.select({ id: shoppingItems.id }).from(shoppingItems).where(eq(shoppingItems.listId, id))) await share(db, 'listItem', i.id, 'deleted', now);
  await share(db, 'list', id, 'deleted', now);
  await db.delete(shoppingItems).where(eq(shoppingItems.listId, id));
  await db.delete(shoppingLists).where(eq(shoppingLists.id, id));
  await forgetList(db, id);
}

export async function removeItem(db: Db, id: number, now: Date = new Date()): Promise<void> {
  await share(db, 'listItem', id, 'deleted', now); // before the delete: the share link and the privacy flag are still readable
  await db.delete(shoppingItems).where(eq(shoppingItems.id, id));
}

export async function wordLink(db: Db, wordNorm: string): Promise<{ productId: number; source: 'ai' | 'manual'; confidence: number | null } | null> {
  const [r] = await db.select({ productId: shoppingWordLinks.productId, source: shoppingWordLinks.source, confidence: shoppingWordLinks.confidence }).from(shoppingWordLinks).where(eq(shoppingWordLinks.wordNorm, wordNorm));
  return r ?? null;
}

/** A manual link is never overwritten by an ai one; a manual one replaces whatever is there. */
export async function setWordLink(db: Db, wordNorm: string, productId: number, source: 'ai' | 'manual', confidence: number | null): Promise<void> {
  await db.insert(shoppingWordLinks).values({ wordNorm, productId, source, confidence })
    .onConflictDoUpdate({ target: shoppingWordLinks.wordNorm, set: { productId, source, confidence }, ...(source === 'ai' ? { setWhere: sql`${shoppingWordLinks.source} <> 'manual'` } : {}) });
}

/** When and where each product was last bought: ONE grouped statement over receipt_items_product_idx (the bare columns come from the row holding max(): the latest purchase). `chain` is the store's chain id, or its merchant name for a store that is no chain. */
export async function lastBoughtByProduct(db: Db, productIds: number[]): Promise<Map<number, { at: string; chain: string }>> {
  if (!productIds.length) return new Map();
  type V = [number, string, string, string];
  const rows = (await db.values<V>(sql`
    select ri.product_id, max(r.purchased_at), r.source, r.merchant from receipt_items ri join receipts r on r.id = ri.receipt_id
      where ri.product_id in (${sql.join(productIds.map((i) => sql`${i}`), sql`, `)}) group by ri.product_id`)) as unknown as V[];
  return new Map(rows.map(([id, at, source, merchant]) => [id, { at, chain: chainOf(source, merchant) }]));
}

// 13 bound values per row; SQLite allows 999 per statement.
export async function saveQuotes(db: Db, rows: Omit<typeof priceQuotes.$inferInsert, 'id'>[]): Promise<void> {
  for (let n = 0; n < rows.length; n += 25) await db.insert(priceQuotes).values(rows.slice(n, n + 25));
}

/** Distinct purchase days per product (>= 3 days, since `since`): ONE statement, receipts first (as listStapleLines). */
export async function purchaseRhythmInputs(db: Db, since: string): Promise<RhythmInput[]> {
  const rows = (await db.values<[number, string]>(sql`select ri.product_id, group_concat(distinct substr(r.purchased_at, 1, 10))
    from receipts r cross join receipt_items ri on ri.receipt_id = r.id
    where ri.product_id is not null and r.purchased_at >= ${since}
    group by ri.product_id having count(distinct substr(r.purchased_at, 1, 10)) >= 3`)) as unknown as [number, string][];
  return rows.map(([productId, days]) => ({ productId, dates: days.split(',').sort() }));
}

const skippedKey = (listId: number) => `list.skipped.${listId}`;

export async function skippedSuggestions(db: Db, listId: number): Promise<Set<number>> {
  return new Set((await getSetting<number[]>(db, skippedKey(listId))) ?? []);
}

export async function skipSuggestion(db: Db, listId: number, productId: number): Promise<void> {
  const s = await skippedSuggestions(db, listId);
  s.add(productId);
  await setSetting(db, skippedKey(listId), [...s]);
}

/** Every cached quote for these queries asked at or after `since` (cached_at; rows from before 0028 age by fetched_at): one statement per 500 queries, one for a whole check. */
export async function cachedQuotesFor(db: Db, queryNorms: string[], since: string): Promise<QuoteRow[]> {
  const rows: QuoteRow[] = [];
  for (let n = 0; n < queryNorms.length; n += 500) { // SQLite allows 999 bound values per statement
    rows.push(...await db.select().from(priceQuotes).where(and(inArray(priceQuotes.queryNorm, queryNorms.slice(n, n + 500)), gte(sql`coalesce(${priceQuotes.cachedAt}, ${priceQuotes.fetchedAt})`, since))).orderBy(asc(priceQuotes.fetchedAt), asc(priceQuotes.id)));
  }
  return rows;
}

/** The products that were found for these words before `before` and are still kept (30 days), each once; no price: it no longer counts. Served by price_quotes_lookup_idx. */
export async function pastProductsFor(db: Db, queryNorms: string[], before: string): Promise<Pick<QuoteRow, 'queryNorm' | 'storeKey' | 'title' | 'sizeNorm' | 'unit' | 'kind'>[]> {
  const rows: Awaited<ReturnType<typeof pastProductsFor>> = [];
  for (let n = 0; n < queryNorms.length; n += 500) {
    rows.push(...await db.selectDistinct({ queryNorm: priceQuotes.queryNorm, storeKey: priceQuotes.storeKey, title: priceQuotes.title, sizeNorm: priceQuotes.sizeNorm, unit: priceQuotes.unit, kind: priceQuotes.kind }).from(priceQuotes)
      .where(and(inArray(priceQuotes.queryNorm, queryNorms.slice(n, n + 500)), lt(sql`coalesce(${priceQuotes.cachedAt}, ${priceQuotes.fetchedAt})`, before))));
  }
  return rows;
}

/** How many receipt lines each of these products has (the "most bought" ranking): ONE statement. */
export async function purchaseCounts(db: Db, productIds: number[]): Promise<Map<number, number>> {
  if (!productIds.length) return new Map();
  const rows = (await db.values<[number, number]>(sql`select product_id, count(*) from receipt_items where product_id in (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)}) group by product_id`)) as unknown as [number, number][];
  return new Map(rows);
}

/** The size per pack a product is usually bought in (its most common receipt-line size per unit; the larger on a tie): ONE statement. */
export async function usualSizes(db: Db, productIds: number[]): Promise<Map<number, { sizeNorm: number; unit: 'kg' | 'l' | 'pc' }>> {
  if (!productIds.length) return new Map();
  const rows = (await db.values<[number, string, number, number]>(sql`select product_id, unit_norm, round(quantity_norm / qty, 3) as size, count(*) as n from receipt_items where product_id in (${sql.join(productIds.map((id) => sql`${id}`), sql`, `)}) and quantity_norm > 0 and qty > 0 and unit_norm in ('kg', 'l', 'pc') group by product_id, unit_norm, size order by n asc, size asc`)) as unknown as [number, string, number, number][];
  const out = new Map<number, { sizeNorm: number; unit: 'kg' | 'l' | 'pc' }>();
  for (const [id, unit, size] of rows) out.set(id, { sizeNorm: size, unit: unit as 'kg' | 'l' | 'pc' }); // ascending: the last row of a product is its most common
  return out;
}

/** Drops cached quotes asked before `before` (the 6 h cache never reads them): one DELETE, served by price_quotes_cached_idx (rows from before 0028 by price_quotes_fetched_idx). */
export async function pruneQuotes(db: Db, before: string): Promise<void> {
  await db.delete(priceQuotes).where(or(lt(priceQuotes.cachedAt, before), and(isNull(priceQuotes.cachedAt), lt(priceQuotes.fetchedAt, before))));
}

/** The category key (its colour) of each of these products: one statement. */
export async function productCategoryKeys(db: Db, productIds: number[]): Promise<Map<number, string>> {
  if (!productIds.length) return new Map();
  const rows = await db.select({ id: products.id, key: categories.key }).from(products)
    .innerJoin(subcategories, eq(subcategories.id, products.subcategoryId)).innerJoin(categories, eq(categories.id, subcategories.categoryId))
    .where(inArray(products.id, productIds));
  return new Map(rows.map((r) => [r.id, r.key]));
}

export type VerdictRow = typeof priceVerdicts.$inferSelect;
/** In place of the question's version: the owner said so. */
export const OWNER_VERDICT = 'owner';
/** The verdicts kept for these wanted products (one statement per 500). */
export async function verdictsFor(db: Db, wantedNorms: string[]): Promise<VerdictRow[]> {
  const rows: VerdictRow[] = [];
  for (let n = 0; n < wantedNorms.length; n += 500) rows.push(...await db.select().from(priceVerdicts).where(inArray(priceVerdicts.wantedNorm, wantedNorms.slice(n, n + 500))));
  return rows;
}
/** 9 bound values per row, 25 rows a statement; a pair judged again replaces its old verdict, but never what the owner said of it: a check that began before that tap ends after it. */
export async function saveVerdicts(db: Db, rows: VerdictRow[]): Promise<void> {
  for (let n = 0; n < rows.length; n += 25) {
    await db.insert(priceVerdicts).values(rows.slice(n, n + 25)).onConflictDoUpdate({ target: [priceVerdicts.wantedNorm, priceVerdicts.store, priceVerdicts.titleNorm, priceVerdicts.unit, priceVerdicts.sizeNorm], set: { verdict: sql`excluded.verdict`, yes: sql`excluded.yes`, promptVersion: sql`excluded.prompt_version`, judgedAt: sql`excluded.judged_at` },
      setWhere: sql`${priceVerdicts.promptVersion} <> ${OWNER_VERDICT} or excluded.prompt_version = ${OWNER_VERDICT}` });
  }
}
type VerdictKey = Pick<VerdictRow, 'wantedNorm' | 'store' | 'titleNorm' | 'unit' | 'sizeNorm'>;
const isPair = (k: VerdictKey) => and(eq(priceVerdicts.wantedNorm, k.wantedNorm), eq(priceVerdicts.store, k.store), eq(priceVerdicts.titleNorm, k.titleNorm), eq(priceVerdicts.unit, k.unit), eq(priceVerdicts.sizeNorm, k.sizeNorm));
/** What was said of one pair, by the classifier or the owner. */
export async function verdictOf(db: Db, k: VerdictKey): Promise<VerdictRow | null> {
  return (await db.select().from(priceVerdicts).where(isPair(k)))[0] ?? null;
}
export async function forgetVerdict(db: Db, k: VerdictKey): Promise<void> { await db.delete(priceVerdicts).where(isPair(k)); }
/** Drops the classifier's verdicts from before `before`; the owner's answers have no age. One DELETE, served by price_verdicts_judged_idx. */
export async function pruneVerdicts(db: Db, before: string): Promise<void> {
  await db.delete(priceVerdicts).where(and(lt(priceVerdicts.judgedAt, before), ne(priceVerdicts.promptVersion, OWNER_VERDICT)));
}

export interface Planned { itemId: number; store: string; cents: number; source: string }
/**
 * A chosen plan on its items: ONE UPDATE per 80 items (a CASE per column), not one per item, so a crash leaves at most
 * a later chunk unplanned. No db.transaction (src/data/demo/seed.ts explains the driver trap). Items of `itemIds` with no
 * entry in `planned` lose their plan.
 */
export async function setPlanned(db: Db, listId: number, itemIds: number[], planned: Planned[], now: Date): Promise<void> {
  const at = new Map(planned.map((p) => [p.itemId, p]));
  for (let n = 0; n < itemIds.length; n += 80) {
    const ids = itemIds.slice(n, n + 80);
    const when = (f: (p: Planned | undefined) => string | number | null) => sql.join(ids.map((id) => sql`when ${id} then ${f(at.get(id))}`), sql` `);
    await db.run(sql`update shopping_items set planned_store = case id ${when((p) => p?.store ?? null)} end, planned_cents = case id ${when((p) => p?.cents ?? null)} end,
      planned_source = case id ${when((p) => p?.source ?? null)} end, updated_at = ${now.toISOString()}
      where list_id = ${listId} and id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
  }
}
/** Whether a price check got an answer to every question (`complete`), and per shop the items it got none about, also when asked again (S-21). */
export interface Outcome { complete: boolean; failed: Record<string, number[]> }
/**
 * What the last price check of a list came to: the list's own screen and the Shopping page both follow it, also after a restart. `best`: the
 * shop that is surely the best for the whole list, with a guess in the amount or not. `sig`: the list as it was (listSig). `until`: from then
 * on the list no longer has these prices. A setting: small, and it stays on this phone.
 */
export interface ListCheck extends Outcome { sig: string; /** The list was another one when the check ended: nothing is named until the next, also when it is changed back (S-30). */ changed?: true; until: string; /** Until when these prices are kept at all; `until` can be midnight before that. */ fresh?: string; best: { store: string; cents: number; estimated: boolean } | null }
/** What a list's prices depend on: its shops, its shopping day and what each item asks for. A tick or a new name is not in it. */
export const listSig = (l: Pick<List, 'storeKeys' | 'shoppingDay'>, p: ListProgress | undefined): string =>
  JSON.stringify([[...l.storeKeys].sort(), l.shoppingDay, (p?.items ?? '').split('\n').sort()]);
export const listSignature = async (db: Db, list: Pick<List, 'id' | 'storeKeys' | 'shoppingDay'>): Promise<string> => listSig(list, (await listProgress(db, [list.id]))[0]);
/** What was kept of the last check of these lists: one statement. */
export async function readListChecks(db: Db, ids: number[]): Promise<Map<number, ListCheck>> {
  const kept = await getSettings<ListCheck>(db, ids.map(listCheckKey));
  return new Map(ids.flatMap((id): [number, ListCheck][] => { const c = kept.get(listCheckKey(id)); return c ? [[id, c]] : []; }));
}
/** What the last check of a list is worth now. `stands`: the list is as it was, and has the same prices. `changed`: it is another list, or another day. `over`: its first price is as old as prices are kept. */
export type CheckStatus = 'stands' | 'changed' | 'over';
/** The kept check of one list, and what it is worth now. */
export async function standingCheck(db: Db, list: List, now: Date): Promise<{ check: ListCheck; status: CheckStatus } | null> {
  const check = (await readListChecks(db, [list.id])).get(list.id), at = now.toISOString();
  if (!check) return null;
  return { check, status: check.fresh != null && check.fresh <= at ? 'over' : !check.changed && check.until > at && check.sig === await listSignature(db, list) ? 'stands' : 'changed' };
}
export async function setListCheck(db: Db, id: number, check: ListCheck | null): Promise<void> {
  if (check) await setSetting(db, listCheckKey(id), check); else await deleteSetting(db, listCheckKey(id));
}

/** item -> the day its planned price is from ('YYYY-MM-DD'): a chosen plan keeps its amounts for days. A setting, so it stays on this phone. Empty for a plan chosen before Kompas kept it. */
export async function plannedDays(db: Db, listId: number): Promise<Record<number, string>> {
  return (await getSetting<Record<number, string>>(db, plannedDaysKey(listId))) ?? {};
}
export async function setPlannedDays(db: Db, listId: number, days: Record<number, string> | null): Promise<void> {
  if (days) await setSetting(db, plannedDaysKey(listId), days); else await deleteSetting(db, plannedDaysKey(listId));
}
/** "Back to prices": every item of the list forgets its plan: one UPDATE. */
export async function clearPlanned(db: Db, listId: number, now: Date): Promise<void> {
  await db.update(shoppingItems).set({ plannedStore: null, plannedCents: null, plannedSource: null, updatedAt: now.toISOString() }).where(eq(shoppingItems.listId, listId));
}

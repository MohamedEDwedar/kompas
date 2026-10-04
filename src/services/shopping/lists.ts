import { and, eq, inArray, lt } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, products, shoppingLists, subcategories } from '@/data/schema';
import { addItem, closeList, createList, getList, listItems, purchaseRhythmInputs, skippedSuggestions, type ItemRow, type List } from '@/data/repos/shopping';
import { periodFor, rhythmSuggestions } from '@/engine/shopping';
import { addDays, amsterdamDay } from '@/lib/dateMath';

const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** The old shopping day's weekday in the new period (null when none or it does not fit). */
function shiftedDay(old: List, startsOn: string, endsOn: string): string | null {
  if (!old.shoppingDay) return null;
  const day = addDays(startsOn, (dow(old.shoppingDay) - dow(startsOn) + 7) % 7);
  return day <= endsOn ? day : null;
}

/** A new open list for the period of `day`, same name/rhythm/stores, with the old list's items picked by `keep`, one row per product (text when unlinked). */
async function copyList(db: Db, old: List, day: string, now: Date, keep: (i: ItemRow) => boolean): Promise<number> {
  const { startsOn, endsOn } = periodFor(old.rhythm, day);
  const id = await createList(db, { name: old.name, rhythm: old.rhythm, startsOn, endsOn, stores: old.storeKeys, shoppingDay: shiftedDay(old, startsOn, endsOn) }, now);
  const seen = new Set<string>();
  for (const i of (await listItems(db, old.id)).filter(keep)) {
    const k = i.productId != null ? `p${i.productId}` : `t${i.text.trim().toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    await addItem(db, { listId: id, text: i.text, productId: i.productId, qty: i.qty, unit: i.unit, origin: i.always ? 'always' : 'carried', always: !!i.always }, now);
  }
  return id;
}
const carry = (i: ItemRow) => !i.checked || !!i.always;

/** Expire open lists whose period ended; one new list per recurring rhythm for the current period. Nothing due = one select. */
export async function renewDueLists(db: Db, now: Date): Promise<number[]> {
  const today = amsterdamDay(now);
  const due = await db.select({ id: shoppingLists.id }).from(shoppingLists).where(and(eq(shoppingLists.status, 'open'), lt(shoppingLists.endsOn, today)));
  if (!due.length) return [];
  const expired = (await Promise.all(due.map(({ id }) => getList(db, id)))).filter((l): l is List => !!l);
  // a series is name + rhythm; the lists left open that are not due end on or after today and block their own series
  const key = (l: { name: string; rhythm: string }) => `${l.rhythm}|${l.name}`;
  const dueIds = new Set(due.map((d) => d.id));
  const open = new Set((await db.select({ id: shoppingLists.id, name: shoppingLists.name, rhythm: shoppingLists.rhythm }).from(shoppingLists).where(eq(shoppingLists.status, 'open'))).filter((l) => !dueIds.has(l.id)).map(key));
  const created: number[] = [];
  // newest first: the first expired list of a series is the one renewed, older misses of it are skipped.
  // The successor is created BEFORE the old list closes: a crash in between leaves the old list due, and the next run
  // sees the successor in `open` and only closes it (no lost series, no duplicate).
  for (const l of expired.sort((a, b) => b.endsOn.localeCompare(a.endsOn) || b.id - a.id)) {
    if (l.rhythm !== 'once' && !open.has(key(l))) {
      open.add(key(l));
      created.push(await copyList(db, l, today, now, carry));
    }
    await closeList(db, l.id, 'expired', now);
  }
  return created;
}

/** "Done": the list is done and the next period's list carries the unticked and always items (null for 'once'). */
export async function finishList(db: Db, listId: number, now: Date): Promise<number | null> {
  const l = await getList(db, listId);
  if (!l || l.status !== 'open') return null;
  await closeList(db, listId, 'done', now);
  if (l.rhythm === 'once') return null;
  const next = addDays(l.endsOn, 1);
  const today = amsterdamDay(now);
  return copyList(db, l, next > today ? next : today, now, carry);
}

/** "Use again": every item (ticked ones unticked) in a new open list of the current period. */
export async function reuseList(db: Db, listId: number, now: Date): Promise<number> {
  const l = (await getList(db, listId))!;
  return copyList(db, l, amsterdamDay(now), now, () => true);
}

export interface Due { productId: number; canonicalName: string; nameEn: string | null; nameAr: string | null; categoryKey: string | null; daysSince: number; intervalDays: number }

/** Products due again for this list (not on it, not skipped). */
export async function suggestionsFor(db: Db, listId: number, today: string): Promise<Due[]> {
  const exclude = await skippedSuggestions(db, listId);
  for (const i of await listItems(db, listId)) if (i.productId != null) exclude.add(i.productId);
  const found = rhythmSuggestions(await purchaseRhythmInputs(db, addDays(today, -365)), today, exclude);
  if (!found.length) return [];
  const names = new Map((await db.select({ id: products.id, canonicalName: products.canonicalName, nameEn: products.nameEn, nameAr: products.nameAr, categoryKey: categories.key })
    .from(products).leftJoin(subcategories, eq(subcategories.id, products.subcategoryId)).leftJoin(categories, eq(categories.id, subcategories.categoryId))
    .where(inArray(products.id, found.map((s) => s.productId)))).map((p) => [p.id, p]));
  return found.flatMap((s) => { const p = names.get(s.productId); return p ? [{ productId: s.productId, canonicalName: p.canonicalName, nameEn: p.nameEn, nameAr: p.nameAr, categoryKey: p.categoryKey, daysSince: s.daysSince, intervalDays: s.intervalDays }] : []; });
}

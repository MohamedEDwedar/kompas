import { and, eq, inArray, lt } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, products, shoppingLists, subcategories } from '@/data/schema';
import { addItem, closeList, createList, getList, listItems, purchaseRhythmInputs, skippedSuggestions, type ItemRow, type List } from '@/data/repos/shopping';
import { periodFor, rhythmSuggestions, type Rhythm } from '@/engine/shopping';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { autoListName, autoNameLang } from './listName';

const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** The old shopping day's weekday in the new period (null when none or it does not fit). */
function shiftedDay(old: List, startsOn: string, endsOn: string): string | null {
  if (!old.shoppingDay) return null;
  const day = addDays(startsOn, (dow(old.shoppingDay) - dow(startsOn) + 7) % 7);
  return day <= endsOn ? day : null;
}

/** A new open list for the period of `day`, same rhythm/stores, with the old list's items picked by `keep`, one row per product (text when unlinked).
 *  The name is copied as typed; an auto name ("Weekly 14–20 Sep") becomes the auto name of the new period, in its own language. */
const itemKey = (i: ItemRow) => i.productId != null ? `p${i.productId}` : `t${i.text.trim().toLowerCase()}`;
/**
 * With `into` (a successor a crashed run left part-copied) only the items it does not have yet are added.
 * What was Private stays Private: the list's switch and each item's go over with the row. A list that is there already and is not Private
 * (made by hand, or by a version that lost the switch) gets the items of a Private one as Private items.
 */
async function copyList(db: Db, old: List, day: string, now: Date, keep: (i: ItemRow) => boolean, into?: number): Promise<number> {
  const { startsOn, endsOn } = periodFor(old.rhythm, day);
  const lang = autoNameLang(old);
  const name = lang ? autoListName(old.rhythm, startsOn, endsOn, lang) : old.name;
  const id = into ?? await createList(db, { name, rhythm: old.rhythm, startsOn, endsOn, stores: old.storeKeys, shoppingDay: shiftedDay(old, startsOn, endsOn), private: !!old.private }, now);
  const hide = !!old.private && into != null && !(await getList(db, into))?.private;
  const seen = new Set<string>(into != null ? (await listItems(db, id)).map(itemKey) : []);
  for (const i of (await listItems(db, old.id)).filter(keep)) {
    const k = itemKey(i);
    if (seen.has(k)) continue;
    seen.add(k);
    await addItem(db, { listId: id, text: i.text, productId: i.productId, qty: i.qty, unit: i.unit, origin: i.always ? 'always' : 'carried', always: !!i.always, private: hide || !!i.private }, now);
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
  // a series is name + rhythm (an auto name is one series across periods, per language); the lists left open that are not due end on or after today and block their own series
  const key = (l: { name: string; rhythm: Rhythm; startsOn: string; endsOn: string }) => `${l.rhythm}|${autoNameLang(l) ? `auto:${autoNameLang(l)}` : l.name}`;
  const dueIds = new Set(due.map((d) => d.id));
  const open = new Map((await db.select({ id: shoppingLists.id, name: shoppingLists.name, rhythm: shoppingLists.rhythm, startsOn: shoppingLists.startsOn, endsOn: shoppingLists.endsOn }).from(shoppingLists).where(eq(shoppingLists.status, 'open'))).filter((l) => !dueIds.has(l.id)).map((l) => [key(l), l] as const));
  const created: number[] = [];
  const handled = new Set<string>(); // series already renewed or completed this run (older misses only close)
  // newest first: the first expired list of a series is the one renewed, older misses of it are skipped.
  // The successor is created BEFORE the old list closes: a crash in between leaves the old list due, and the next run
  // sees the successor in `open`, adds the items it lacks and closes the old list (no lost series, no duplicate).
  for (const l of expired.sort((a, b) => b.endsOn.localeCompare(a.endsOn) || b.id - a.id)) {
    if (l.rhythm !== 'once' && !handled.has(key(l))) {
      handled.add(key(l));
      const succ = open.get(key(l));
      if (!succ) {
        const id = await copyList(db, l, today, now, carry);
        const next = periodFor(l.rhythm, today);
        open.set(key(l), { id, name: l.name, rhythm: l.rhythm, ...next });
        created.push(id);
      } else if (succ.startsOn === periodFor(l.rhythm, today).startsOn) await copyList(db, l, today, now, carry, succ.id); // complete a part-copied successor
    }
    await closeList(db, l.id, 'expired', now);
  }
  return created;
}

const finishing = new Set<number>(); // a double tap must not make two successors
/** "Done": the list is done and the next period's list carries the unticked and always items (null for 'once').
 *  The successor is made BEFORE the list closes (as renewDueLists does): a crash in between leaves the list open to finish again. */
export async function finishList(db: Db, listId: number, now: Date): Promise<number | null> {
  if (finishing.has(listId)) return null;
  finishing.add(listId);
  try {
    const l = await getList(db, listId);
    if (!l || l.status !== 'open') return null;
    let id: number | null = null;
    if (l.rhythm !== 'once') {
      const next = addDays(l.endsOn, 1);
      const today = amsterdamDay(now);
      id = await copyList(db, l, next > today ? next : today, now, carry);
    }
    await closeList(db, listId, 'done', now);
    return id;
  } finally {
    finishing.delete(listId);
  }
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

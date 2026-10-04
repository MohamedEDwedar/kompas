import type { Db } from '@/data/db';
import { addItem, listItems, setWordLink, updateItem, updateList } from '@/data/repos/shopping';
import { resolveTyped } from './addItem';
import { itemNorm } from '@/normalise/item';
import { toViews, type CandidateView } from './candidates';
import { clearPlan } from './prices';

// The list page's writes that take more than one statement or change what a plan was made for. The hook only calls these.
export type Added = { kind: 'linked' | 'free'; itemId: number } | { kind: 'pick'; itemId: number; options: CandidateView[] };
export interface NewItem { qty?: number; unit?: 'pc' | 'kg' | 'l' | null; always?: boolean }

/** A chosen plan is only true for the basket it was made for: a change to the basket forgets it. Once receipts paid for items the plan is the record the paid-vs-planned lines compare with, so it stays. */
async function forgetPlan(db: Db, listId: number, now: Date): Promise<void> {
  const items = await listItems(db, listId);
  if (items.some((i) => i.paidCents != null) || !items.some((i) => i.plannedCents != null || i.plannedStore != null)) return;
  await clearPlan(db, listId, now);
}

/** Typed words: a remembered or confident match links at once, an unsure one is added as the words and the caller asks which product. */
export async function addTyped(db: Db, listId: number, text: string, o: NewItem, now: Date): Promise<Added> {
  const words = text.trim();
  if (!words) throw new Error('nothing typed');
  const r = await resolveTyped(db, words);
  const itemId = await addItem(db, { listId, text: words, origin: 'typed', ...o, productId: r.kind === 'linked' ? r.productId : null }, now);
  await forgetPlan(db, listId, now);
  return r.kind === 'pick' ? { kind: 'pick', itemId, options: await toViews(db, r.options) } : { kind: r.kind, itemId };
}

/** "None of these: keep my words": the words as they are, linked to nothing. */
export async function addFree(db: Db, listId: number, text: string, o: NewItem, now: Date): Promise<number> {
  const words = text.trim();
  if (!words) throw new Error('nothing typed');
  const id = await addItem(db, { listId, text: words, productId: null, origin: 'typed', ...o }, now);
  await forgetPlan(db, listId, now);
  return id;
}

/** A product the owner picked among what they bought before; the typed word is remembered as theirs. */
export async function addProduct(db: Db, listId: number, c: { productId: number; canonicalName: string; unit: NewItem['unit'] }, typed: string, o: NewItem, now: Date): Promise<number> {
  if (itemNorm(typed)) await setWordLink(db, itemNorm(typed), c.productId, 'manual', null);
  const id = await addItem(db, { listId, text: c.canonicalName, productId: c.productId, origin: 'typed', ...o, unit: o.unit ?? c.unit }, now);
  await forgetPlan(db, listId, now);
  return id;
}

/** What is due again, accepted onto the list. */
export async function addSuggested(db: Db, listId: number, s: { productId: number; canonicalName: string }, now: Date): Promise<number> {
  const id = await addItem(db, { listId, text: s.canonicalName, productId: s.productId, origin: 'suggested' }, now);
  await forgetPlan(db, listId, now);
  return id;
}

/** The pick sheet's choice: the item takes the product and the word it was typed as is remembered. */
export async function chooseProduct(db: Db, listId: number, itemId: number, productId: number, now: Date): Promise<void> {
  const row = (await listItems(db, listId)).find((i) => i.id === itemId);
  if (row && itemNorm(row.text)) await setWordLink(db, itemNorm(row.text), productId, 'manual', null);
  await updateItem(db, itemId, { productId }, now);
}

/** The sheet's Save for one item: quantity, unit, always. A new quantity or unit changes what the plan costs. */
export async function updateItemFields(db: Db, listId: number, itemId: number, p: { qty: number; unit: 'pc' | 'kg' | 'l' | null; always: boolean }, now: Date): Promise<void> {
  const was = (await listItems(db, listId)).find((i) => i.id === itemId);
  await updateItem(db, itemId, { qty: p.qty, unit: p.unit, always: p.always ? 1 : 0 }, now);
  if (was && (was.qty !== p.qty || was.unit !== p.unit)) await forgetPlan(db, listId, now);
}

/** The stores a list compares: a new set means the plan has to be made again. */
export async function setListStores(db: Db, listId: number, keys: string[], now: Date): Promise<void> {
  await updateList(db, listId, { stores: keys }, now);
  await forgetPlan(db, listId, now);
}

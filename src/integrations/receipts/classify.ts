import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { products, receiptItems, receipts } from '@/data/schema';
import { findAlias, findAliases, listProducts, subcategoryByName, upsertAlias, upsertProduct, type Unit } from '@/data/repos/products';
import { stampOwnerEdit } from '@/data/repos/receipts';
import { recordCorrection } from '@/data/repos/rules';
import { SUBCATEGORIES, itemKindOf } from '@/data/seed/subcategories';
import { extractQuantity, levenshtein, nameNorm } from '@/normalise/item';
import { generate, ModelError } from '@/integrations/model';
import { engineFor } from '@/integrations/ai/route';
import { modelReady } from '@/integrations/model';
import { ITEM_OPTIONS, ITEMS_JEV_VERSION, itemQuestion, MAX_QUESTIONS } from '@/integrations/ai/classifyQuestions';
import { band, classifierReady, classify, classifyBatched, partialAnswers, type ChoiceAnswer } from '@/integrations/classifier';
import { MAX_KNOWN_PRODUCTS, NEW_PRODUCT, PRODUCT_JEV_VERSION, productQuestion } from './productQuestions';
import { buildItemMessages, ItemMapSchema, ITEM_PRODUCTS_PROMPT, type ItemMapRow } from '@/integrations/llm/prompts/itemProducts';
import { log } from '@/lib/log';

const PRODUCT_TASK = 'receiptProduct';

// `receiptId` keeps Jev's requests to one receipt (its shared `lines` state never mixes receipts); without it the
// items are taken as one receipt per store, as the pipeline sends them.
export interface ItemInput { receiptItemId: number; name: string; store: string | null; priceCents: number; receiptId?: number }

// Build spec §26.2 / §27.1: below REVIEW the item asks the owner; ≤ 100 names per request.
const REVIEW = 0.7;
const BATCH = 100;
// A near-duplicate product merges only within one subcategory and only for names long enough that two
// edits cannot turn one food into another ("ui" → "ei").
const MERGE_DISTANCE = 2;
const MERGE_MIN_LENGTH = 5;
const SKIP: ModelError['code'][] = ['not-configured', 'network', 'auth', 'rate-limit'];
const GROCERY = SUBCATEGORIES.filter((s) => s.category === CATEGORY_KEY.groceries).map((s) => s.name);
const PLAIN_HYPHEN = (s: string) => s.replace(/[‐-―]/g, '-').trim();
const DEPOSIT = 'Statiegeld & korting';
const eur = (cents: number) => Math.round(cents) / 100;

type Subs = Map<string, number>; // subcategory name → id
async function grocerySubcategories(db: Db): Promise<Subs> {
  const out: Subs = new Map();
  for (const name of GROCERY) {
    const id = await subcategoryByName(db, CATEGORY_KEY.groceries, name);
    if (id != null) out.set(name, id);
  }
  return out;
}

async function writeItem(db: Db, id: number, rawName: string, v: { productId: number | null; canonicalName: string | null; subcategory: string; subcategoryId: number; source: 'alias' | 'llm' | 'jev'; review: boolean; unit?: Unit | null; quantity?: number | null }) {
  // The pack size from the printed name (else the model's reading of it), times the line's count: the
  // quantity the line total pays for, so a price per kilo or litre stays right on "2 × …" lines.
  const size = extractQuantity(rawName) ?? (v.quantity != null && v.unit ? { quantity: v.quantity, unit: v.unit } : null);
  const [line] = await db.select({ qty: receiptItems.qty }).from(receiptItems).where(eq(receiptItems.id, id));
  const q = size && { quantity: Math.round(size.quantity * (line?.qty ?? 1) * 1000) / 1000, unit: size.unit };
  await db.update(receiptItems).set({
    productId: v.productId, canonicalName: v.canonicalName, subcategoryId: v.subcategoryId, itemKind: itemKindOf(v.subcategory), kindSource: v.source,
    quantityNorm: q?.quantity ?? null, unitNorm: q?.unit ?? null, needsReview: v.review ? 1 : 0,
  }).where(eq(receiptItems.id, id));
}

/** Alias hits written in one statement: what writeItem writes (source 'alias', no review), the line's qty read in one select. */
async function writeAliasHits(db: Db, hits: { it: ItemInput; h: { productId: number; canonicalName: string; subcategoryId: number } }[], nameOfSub: Map<number, string>) {
  if (!hits.length) return;
  const qtys = new Map((await db.all<{ id: number; qty: number }>(sql`SELECT id, qty FROM receipt_items WHERE id IN (SELECT value FROM json_each(${JSON.stringify(hits.map((x) => x.it.receiptItemId))}))`)).map((r) => [r.id, r.qty]));
  const rows = hits.map(({ it, h }) => {
    const size = extractQuantity(it.name);
    const q = size && Math.round(size.quantity * (qtys.get(it.receiptItemId) ?? 1) * 1000) / 1000;
    return [it.receiptItemId, h.productId, h.canonicalName, h.subcategoryId, itemKindOf(nameOfSub.get(h.subcategoryId) ?? ''), q, size?.unit ?? null];
  });
  await db.run(sql`UPDATE receipt_items SET product_id = json_extract(j.value, '$[1]'), canonical_name = json_extract(j.value, '$[2]'), subcategory_id = json_extract(j.value, '$[3]'),
    item_kind = json_extract(j.value, '$[4]'), kind_source = 'alias', quantity_norm = json_extract(j.value, '$[5]'), unit_norm = json_extract(j.value, '$[6]'), needs_review = 0
    FROM json_each(${JSON.stringify(rows)}) j WHERE receipt_items.id = json_extract(j.value, '$[0]')`);
}

// The product an answer names: an existing one when equal or a near-duplicate in the same subcategory, else new.
// H3: once Jev has answered the product question for the line (`exact`), Jev replaced the near-duplicate rule:
// only an equal name is reused.
async function resolveProduct(db: Db, canonical: string, subcategoryId: number, unit: Unit | null, exact = false): Promise<{ id: number; canonicalName: string; subcategoryId: number }> {
  const all = await listProducts(db);
  const same = all.find((p) => p.canonicalName === canonical)
    ?? (exact ? undefined : all.find((p) => p.subcategoryId === subcategoryId && Math.min(p.canonicalName.length, canonical.length) >= MERGE_MIN_LENGTH && levenshtein(p.canonicalName, canonical) <= MERGE_DISTANCE));
  if (same) return same;
  return { id: await upsertProduct(db, canonical, subcategoryId, unit), canonicalName: canonical, subcategoryId };
}

type Miss = ItemInput & { norm: string };
type Out = { classified: number; needsReview: number; llmCalls: number };

/**
 * §26.2 steps 1–4: normalise, alias hit (no call), misses batched per store (one receipt from the pipeline) to the
 * classifier engineFor names. Task 4b: with a TypeSafe key, Jev picks each line's grocery subcategory (≥ 0.80
 * applied, 0.50–0.80 applied with review; the item kind follows with itemKindOf). H3 (Jev everywhere): Jev then picks
 * each placed line's product among the products already known in its subcategory (jevProducts): ≥ 0.80 reused,
 * 0.50–0.80 reused with review. The model, when set up, names the product of every other line (one request), keeping
 * Jev's subcategory where Jev decided and deciding the lines below 0.50 itself; without a model those go to review
 * and the product stays empty.
 * Without a key the model maps products and subcategories
 * (< 0.7 or an unknown subcategory → review). A failed Jev call hands the lines to the model when set up. An
 * unreachable or unconfigured classifier leaves the misses unclassified for classifyPending to retry.
 */
export async function classifyItems(db: Db, items: ItemInput[], opts: { fetchImpl?: typeof fetch } = {}): Promise<Out> {
  const out: Out = { classified: 0, needsReview: 0, llmCalls: 0 };
  if (!items.length) return out;
  const subs = await grocerySubcategories(db);
  const nameOfSub = new Map([...subs].map(([n, id]) => [id, n]));
  const misses: Miss[] = [];
  const hits = await findAliases(db, [...new Set(items.map((it) => nameNorm(it.name)).filter(Boolean))]);
  const hit: { it: ItemInput; h: { productId: number; canonicalName: string; subcategoryId: number } }[] = [];
  for (const it of items) {
    const norm = nameNorm(it.name);
    const h = norm ? hits.get(norm) : undefined;
    if (h) hit.push({ it, h }); else misses.push({ ...it, norm });
  }
  await writeAliasHits(db, hit, nameOfSub);
  out.classified += hit.length;
  if (!misses.length) return out;
  let engine = await engineFor(db, 'itemKinds');
  if (engine === 'rules') return out;

  // Batches per store; on Jev per receipt too, so a request's state holds one receipt's lines (H3). The model keeps
  // today's per-store batches.
  const groups = new Map<string, { store: string; items: Miss[] }>();
  for (const m of misses) {
    const k = engine === 'classifier' ? `${m.store ?? ''}\u0000${m.receiptId ?? ''}` : m.store ?? '';
    const g = groups.get(k) ?? { store: m.store ?? '', items: [] };
    g.items.push(m);
    groups.set(k, g);
  }
  for (const { store, items: group } of groups.values()) {
    for (let i = 0; i < group.length; i += engine === 'classifier' ? MAX_QUESTIONS : BATCH) {
      const batch = group.slice(i, i + (engine === 'classifier' ? MAX_QUESTIONS : BATCH));
      let fixed: Fixed | undefined;
      let lines = batch;
      let exact: Set<number> | undefined;
      if (engine === 'classifier') {
        const r = await jevBatch(db, store, batch, subs, out, opts);
        if (r === null) {
          // Jev failed (refused, network, timeout, 5xx, 422, 429): the model takes this and every later batch when
          // set up; without one every line waits for the next run.
          if (!(await modelReady(db, 'itemKinds'))) return out;
          engine = 'model';
        } else {
          // H3: the known product for the lines Jev placed; a failed call leaves every line to the model, as before.
          const picked = await jevProducts(db, store, batch, r.fixed, out, opts);
          if (!(await modelReady(db, 'itemKinds'))) {
            await db.update(receiptItems).set({ needsReview: 1 }).where(inArray(receiptItems.id, r.low.map((b) => b.receiptItemId)));
            out.needsReview += r.low.length;
            continue;
          }
          // The model names the product of every other line (price per unit, equivalence); Jev's subcategory stays.
          fixed = r.fixed;
          if (picked) {
            lines = batch.filter((b) => !picked.reused.has(b.receiptItemId));
            exact = picked.asked;
          }
        }
      }
      if (!lines.length) continue;
      if ((await modelBatch(db, store, lines, subs, nameOfSub, out, opts, fixed, exact)) === 'stop') return out;
    }
  }
  return out;
}

/** Lines Jev decided (≥ 0.50): the subcategory and review flag the model's product step must keep. */
type Fixed = Map<number, { sub: string; subId: number; review: boolean }>;

/**
 * One Jev request for one receipt's lines (per distinct name): the state is the store and the printed names only.
 * Lines at ≥ 0.50 are written at once (no product yet) and returned in `fixed`; the rest (below 0.50 or `unknown`)
 * in `low`. null when the call failed (a refused key is marked, so later runs skip Jev).
 */
async function jevBatch(db: Db, store: string, batch: Miss[], subs: Subs, out: Out, opts: { fetchImpl?: typeof fetch }): Promise<{ fixed: Fixed; low: Miss[] } | null> {
  if (!(await classifierReady(db))) return null;
  const names = [...new Map(batch.map((b) => [b.norm, b.name])).entries()];
  const idOf = new Map(names.map(([norm], n) => [norm, `i${n}`]));
  let answers: Record<string, ChoiceAnswer>;
  try {
    answers = await classify(db, {
      task: 'itemKinds',
      promptVersion: ITEMS_JEV_VERSION,
      state: { store: store || 'unknown', ...Object.fromEntries(names.map(([norm, name]) => [idOf.get(norm)!, name])) },
      questions: Object.fromEntries(names.map(([norm]) => [idOf.get(norm)!, itemQuestion(idOf.get(norm)!)])),
    }, { fetch: opts.fetchImpl });
  } catch (e) {
    log.warn('itemKinds: jev failed', String(e).slice(0, 120));
    return null;
  }
  const low: Miss[] = [];
  const fixed: Fixed = new Map();
  for (const it of batch) {
    const a = answers[idOf.get(it.norm)!];
    const sub = a.choice === 'unknown' ? undefined : ITEM_OPTIONS[a.choice]?.sub;
    const subId = sub ? subs.get(sub) : undefined;
    const b = band('itemKinds', a.confidence);
    if (!sub || subId == null || b === 'ignore') { low.push(it); continue; }
    const review = b !== 'act';
    await writeItem(db, it.receiptItemId, it.name, { productId: null, canonicalName: null, subcategory: sub, subcategoryId: subId, source: 'jev', review });
    fixed.set(it.receiptItemId, { sub, subId, review });
    out.classified++;
    if (review) out.needsReview++;
  }
  return { fixed, low };
}

/** The known products of a subcategory, most-bought first (ties: oldest first), at most MAX_KNOWN_PRODUCTS. */
async function knownProducts(db: Db, subcategoryId: number): Promise<{ id: number; canonicalName: string }[]> {
  const bought = sql<number>`count(${receiptItems.id})`;
  return db
    .select({ id: products.id, canonicalName: products.canonicalName })
    .from(products)
    .leftJoin(receiptItems, eq(receiptItems.productId, products.id))
    .where(and(eq(products.subcategoryId, subcategoryId), ne(products.canonicalName, NEW_PRODUCT)))
    .groupBy(products.id)
    .orderBy(desc(bought), asc(products.id))
    .limit(MAX_KNOWN_PRODUCTS);
}

/** Lines whose product Jev settled (`reused`), and every line whose product question Jev answered (`asked`). */
type Picked = { reused: Set<number>; asked: Set<number> };

/**
 * H3: one Jev Choice per distinct line Jev placed (not a deposit line), over the products already known in its
 * subcategory plus `new`, in one fan-out request per batch (productQuestions.ts). The state: the store, the batch's
 * line names (one receipt from the pipeline) and per line its name and price. ≥ 0.80 reuses the product and keeps
 * an alias for the next receipt; 0.50–0.80 reuses it and flags the line; below, or `new`, the model names it. null
 * when the call failed (a refused key is marked, so later runs skip Jev).
 */
async function jevProducts(db: Db, store: string, batch: Miss[], fixed: Fixed, out: Out, opts: { fetchImpl?: typeof fetch }): Promise<Picked | null> {
  const picked: Picked = { reused: new Set(), asked: new Set() };
  const byNorm = new Map<string, { it: Miss; sub: string; subId: number }>();
  for (const it of batch) {
    const j = fixed.get(it.receiptItemId);
    if (j && j.sub !== DEPOSIT && !byNorm.has(it.norm)) byNorm.set(it.norm, { it, sub: j.sub, subId: j.subId });
  }
  const known = new Map<number, { id: number; canonicalName: string }[]>();
  for (const { subId } of byNorm.values()) if (!known.has(subId)) known.set(subId, await knownProducts(db, subId));
  const items = [...byNorm.values()]
    .filter((l) => known.get(l.subId)!.length)
    .map((l) => ({ ...l, state: { line: l.it.name, price: eur(l.it.priceCents) }, questions: (path: string) => ({ [path]: productQuestion(path, l.sub, known.get(l.subId)!.map((p) => p.canonicalName)) }) }));
  if (!items.length) return picked;
  if (!(await classifierReady(db))) return null;
  const pathOf = (_: unknown, i: number) => `p${i}`;
  const shared = { store: store || 'unknown', lines: [...new Set(batch.map((b) => b.name))] };
  const answers: Record<string, ChoiceAnswer> = {};
  try {
    Object.assign(answers, await classifyBatched(db, { task: PRODUCT_TASK, promptVersion: PRODUCT_JEV_VERSION }, items, pathOf, { fetch: opts.fetchImpl, shared, maxQuestions: MAX_QUESTIONS }));
  } catch (e) {
    log.warn('receiptProduct: jev failed', String(e).slice(0, 120));
    Object.assign(answers, partialAnswers(e));
    if (!Object.keys(answers).length) return null;
  }
  for (const [i, l] of items.entries()) {
    const a = answers[pathOf(l, i)];
    if (!a) continue; // a request that failed: asked again next time
    const same = batch.filter((b) => b.norm === l.it.norm && fixed.has(b.receiptItemId));
    for (const b of same) picked.asked.add(b.receiptItemId);
    const sure = band(PRODUCT_TASK, a.confidence);
    const product = a.choice === NEW_PRODUCT || sure === 'ignore' ? undefined : known.get(l.subId)!.find((p) => p.canonicalName === a.choice);
    if (!product) continue;
    if (sure === 'act') await upsertAlias(db, l.it.norm, product.id, l.it.store, 'llm');
    for (const b of same) {
      const j = fixed.get(b.receiptItemId)!;
      const review = j.review || sure !== 'act';
      await writeItem(db, b.receiptItemId, b.name, { productId: product.id, canonicalName: product.canonicalName, subcategory: j.sub, subcategoryId: j.subId, source: 'jev', review });
      if (review && !j.review) out.needsReview++;
      picked.reused.add(b.receiptItemId);
    }
  }
  return picked;
}

/**
 * One model request for a batch: products and subcategories. For lines in `fixed` (Jev decided the subcategory) only
 * the product is taken; a missing product leaves the line as Jev wrote it. 'stop' when the model is away (the lines
 * Jev did not decide are retried later).
 */
async function modelBatch(db: Db, store: string, batch: Miss[], subs: Subs, nameOfSub: Map<number, string>, out: Out, opts: { fetchImpl?: typeof fetch }, fixed?: Fixed, exact?: Set<number>): Promise<'stop' | 'ok'> {
  const known: Record<string, string[]> = {};
  for (const p of await listProducts(db)) {
    const n = nameOfSub.get(p.subcategoryId);
    if (n) (known[n] ??= []).push(p.canonicalName);
  }
  const uniq = [...new Map(batch.map((b) => [b.norm, { name_norm: b.norm, name: b.name, price_cents: b.priceCents }])).values()];
  let answer: ItemMapRow[];
  try {
    out.llmCalls++;
    answer = (await generate(db, { task: 'itemKinds', promptVersion: ITEM_PRODUCTS_PROMPT.version, messages: buildItemMessages({ store: store || null, items: uniq, subcategories: GROCERY, knownProducts: known }), output: { json: ItemMapSchema }, maxTokens: 80 * uniq.length + 200 }, { fetchImpl: opts.fetchImpl })).data;
  } catch (e) {
    if (e instanceof ModelError && SKIP.includes(e.code)) { out.llmCalls--; return 'stop'; }
    // Invalid output twice (the adapter already retried once): these items ask the owner.
    log.warn('itemKinds gave up', { code: e instanceof ModelError ? e.code : String(e) });
    const open = batch.filter((b) => !fixed?.has(b.receiptItemId));
    await db.update(receiptItems).set({ needsReview: 1 }).where(inArray(receiptItems.id, open.map((b) => b.receiptItemId)));
    out.needsReview += open.length;
    return 'ok';
  }
  const byNorm = new Map(answer.map((a) => [a.name_norm, a]));
  for (const it of batch) {
    const a = byNorm.get(it.norm);
    if (!a) continue; // left for the next run (a Jev line keeps what Jev wrote)
    const jev = fixed?.get(it.receiptItemId);
    if (jev) {
      if (a.product_canonical && PLAIN_HYPHEN(a.subcategory) !== DEPOSIT) await productForJevLine(db, it, a, jev, exact?.has(it.receiptItemId));
      continue;
    }
    const subName = PLAIN_HYPHEN(a.subcategory);
    const subId = subs.get(subName);
    const unknown = subs.get('Onbekend')!;
    if (subId == null || subName === 'Onbekend' || !a.product_canonical) {
      const review = subId == null || subName === 'Onbekend' || a.confidence < REVIEW;
      await writeItem(db, it.receiptItemId, it.name, { productId: null, canonicalName: null, subcategory: subId == null ? 'Onbekend' : subName, subcategoryId: subId ?? unknown, source: 'llm', review, unit: a.unit, quantity: a.quantity });
      out.classified++;
      if (review) out.needsReview++;
      continue;
    }
    const canonical = nameNorm(a.product_canonical);
    const p = await resolveProduct(db, canonical, subId, a.unit ?? null);
    await upsertAlias(db, it.norm, p.id, it.store, 'llm');
    // A manual alias made meanwhile (or before) wins over this answer.
    const owner = await findAlias(db, it.norm);
    const product = owner && owner.source === 'manual' ? { id: owner.productId, canonicalName: owner.canonicalName, subcategoryId: owner.subcategoryId } : p;
    const review = owner?.source !== 'manual' && a.confidence < REVIEW;
    await writeItem(db, it.receiptItemId, it.name, { productId: product.id, canonicalName: product.canonicalName, subcategory: nameOfSub.get(product.subcategoryId) ?? subName, subcategoryId: product.subcategoryId, source: 'llm', review, unit: a.unit, quantity: a.quantity });
    out.classified++;
    if (review) out.needsReview++;
  }
  return 'ok';
}

/** The model's product for a line whose subcategory Jev decided: same product mapping, Jev's subcategory and flag. */
async function productForJevLine(db: Db, it: Miss, a: ItemMapRow, jev: { sub: string; subId: number; review: boolean }, exact = false): Promise<void> {
  const p = await resolveProduct(db, nameNorm(a.product_canonical!), jev.subId, a.unit ?? null, exact);
  await upsertAlias(db, it.norm, p.id, it.store, 'llm');
  // A manual alias made meanwhile (or before) wins over this answer.
  const owner = await findAlias(db, it.norm);
  const product = owner && owner.source === 'manual' ? { id: owner.productId, canonicalName: owner.canonicalName } : p;
  await writeItem(db, it.receiptItemId, it.name, { productId: product.id, canonicalName: product.canonicalName, subcategory: jev.sub, subcategoryId: jev.subId, source: 'jev', review: jev.review, unit: a.unit, quantity: a.quantity });
}

/** Items never classified (an LLM that was away): retried after each sync. Items waiting on review are left. */
export async function classifyPending(db: Db, opts: { fetchImpl?: typeof fetch } = {}): Promise<{ receiptIds: number[] }> {
  const rows = await db
    .select({ id: receiptItems.id, name: receiptItems.name, price: receiptItems.lineTotalCents, store: receipts.merchant, receiptId: receiptItems.receiptId })
    .from(receiptItems)
    .innerJoin(receipts, eq(receipts.id, receiptItems.receiptId))
    .where(and(isNull(receiptItems.subcategoryId), eq(receiptItems.needsReview, 0)));
  const { classified } = await classifyItems(db, rows.map((r) => ({ receiptItemId: r.id, name: r.name, store: r.store, priceCents: r.price, receiptId: r.receiptId })), opts);
  // The receipts to check lists against: none when nothing was sorted, or every sync would check all unsorted receipts.
  return { receiptIds: classified ? [...new Set(rows.map((r) => r.receiptId))] : [] };
}

/** §26.2 step 5: the owner picks the product; the alias becomes `manual` and every item with that name follows. */
export async function correctItem(db: Db, receiptItemId: number, productCanonical: string, subcategoryId: number): Promise<{ reapplied: number }> {
  const [item] = await db.select().from(receiptItems).where(eq(receiptItems.id, receiptItemId));
  if (!item) return { reapplied: 0 };
  await stampOwnerEdit(db, item.receiptId); // the owner's choice on this receipt; the other same-named lines follow without a stamp
  const norm = nameNorm(item.name);
  const canonical = nameNorm(productCanonical);
  const productId = await upsertProduct(db, canonical, subcategoryId, extractQuantity(item.name)?.unit ?? null);
  await upsertAlias(db, norm, productId, null, 'manual');
  await recordCorrection(db, { task: 'itemKinds', input: JSON.stringify({ name: item.name, name_norm: norm }), wrongOutput: JSON.stringify({ product: item.canonicalName, subcategoryId: item.subcategoryId }), rightOutput: JSON.stringify({ product: canonical, subcategoryId }) });
  const subName = (await grocerySubcategoryName(db, subcategoryId)) ?? '';
  // One statement over the indexed name_norm; the item itself always follows (its own column may still be empty before the repair).
  const hit = norm ? or(eq(receiptItems.nameNorm, norm), eq(receiptItems.id, receiptItemId)) : eq(receiptItems.id, receiptItemId);
  const same = await db.update(receiptItems).set({ productId, canonicalName: canonical, subcategoryId, itemKind: itemKindOf(subName), kindSource: 'manual', needsReview: 0 }).where(hit).returning({ id: receiptItems.id });
  return { reapplied: same.length };
}

async function grocerySubcategoryName(db: Db, id: number): Promise<string | null> {
  for (const [n, sid] of await grocerySubcategories(db)) if (sid === id) return n;
  return null;
}

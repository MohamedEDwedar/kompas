import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cachedQuotesFor, getList, listItems, purchaseCounts, pruneQuotes, pruneVerdicts, saveQuotes, type ItemRow, type QuoteRow } from '@/data/repos/shopping';
import { products } from '@/data/schema';
import { log } from '@/lib/log';
import { PriceNotLoggedIn, PriceRateLimited, PriceSourceUnavailable, PriceTooOld, type PriceSource, type Quote } from '@/integrations/prices/types';
import { priceStoreIds, priceStoreOf, sourcesFor } from '@/integrations/prices';
import { itemNorm } from '@/normalise/item';
import config from '../../../config/prices.json';

export type CheckProgress = { store: string; state: 'busy' | 'ok' | 'failed' }[];
export interface PriceCheckResult { quotes: Map<number, Quote[]>; failed: { store: string; sourceId: string; /** Short and safe to keep (reasonOf). */ reason: string }[]; skipped: number; requests: number; /** Per shop the items it gave no answer about, also when asked again. A shop whose app answered does not miss the price file. */ unanswered: Record<string, number[]> }
export interface PriceCheckDeps { fetch: typeof fetch; now: Date; sources?: PriceSource[]; onProgress?: (p: CheckProgress) => void; /** An item is finished when its lookup at every store has finished (answered, cached, skipped or its source dead): "7 of 12". */ onItem?: (done: number, total: number, itemId: number) => void; /** Items finished at the store being asked, out of all items; restarts at 0 for each store: the bar of the store's own pass. */ onPass?: (store: string, done: number, total: number) => void; /** How long the second round of failed questions may take, over all shops together. */ retryMs?: number }

const CONCURRENCY = 4;
/** The second round of the questions that failed takes no longer than this, over all shops together: the requests have no time limit of their own. */
const RETRY_MS = 15_000;
type Question = { store: string; source: PriceSource; item: ItemRow };
/** Why a source failed, short and safe to keep: the adapters' own fixed messages ("HTTP 406", "network"), else only the error's class. */
const reasonOf = (e: unknown) => (e instanceof PriceSourceUnavailable || e instanceof PriceRateLimited ? e.message : `unexpected ${e instanceof Error ? e.name : 'error'}`).slice(0, 80);
/** The reasons that mean there was no connection: a request that got no answer, and the status a shop's own page gives then. */
export const noConnection = (reason: string | undefined): boolean => reason === 'network' || reason === 'HTTP 0';
/** The price stores of a list: each of its stores as its chain's id, else dropped (nothing to ask there). */
export const listPriceStores = (storeKeys: string[]): string[] => {
  const ids = new Set(priceStoreIds());
  return [...new Set(storeKeys.map((s) => (ids.has(s) ? s : priceStoreOf(s))).filter((s): s is string => s != null))];
};
export const toQuote = (r: QuoteRow): Quote => ({ store: r.storeKey, title: r.title, sizeNorm: r.sizeNorm, unit: r.unit, priceCents: r.priceCents, unitPriceCents: r.unitPriceCents, kind: r.kind, sourceId: r.sourceId, fetchedAt: r.fetchedAt, ...(r.offerJson ? { offer: JSON.parse(r.offerJson) } : {}), ...(r.url ? { url: r.url } : {}) });

/** Per database, for the life of the app: asks in flight (the same ask is made once) and answers with no product (remembered for the TTL, as a row would be: price_quotes holds products only). */
const memos = new WeakMap<Db, { empty: Map<string, number>; pending: Map<string, Promise<Quote[]>> }>();
const memoOf = (db: Db) => { let m = memos.get(db); if (!m) memos.set(db, m = { empty: new Map(), pending: new Map() }); return m; };

/** Runs `fn` over `items` with at most `n` in flight, starting them in order. */
async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) await fn(items[next++]); }));
}

/** Off the render path: the caller starts it from a mutation and shows `onProgress`. A source failing never throws. */
export async function runPriceCheck(db: Db, listId: number, deps: PriceCheckDeps): Promise<PriceCheckResult> {
  const result: PriceCheckResult = { quotes: new Map(), failed: [], skipped: 0, requests: 0, unanswered: {} };
  const list = await getList(db, listId);
  if (!list) return result;
  const monthAgo = new Date(deps.now.getTime() - 30 * 86_400_000).toISOString();
  await pruneQuotes(db, monthAgo);
  await pruneVerdicts(db, monthAgo);
  const items = await listItems(db, listId);
  const productIds = [...new Set(items.map((i) => i.productId).filter((id): id is number => id != null))];
  const [counts, names] = await Promise.all([
    purchaseCounts(db, productIds),
    productIds.length ? db.select({ id: products.id, name: products.canonicalName, unit: products.unit }).from(products).where(inArray(products.id, productIds)) : [],
  ]);
  const productOf = new Map(names.map((p) => [p.id, p]));
  const ordered = [...items].sort((a, b) => (counts.get(b.productId ?? -1) ?? 0) - (counts.get(a.productId ?? -1) ?? 0) || a.sort - b.sort || a.id - b.id);
  const textOf = (i: ItemRow) => (i.productId != null ? productOf.get(i.productId)?.name : undefined) ?? i.text;

  const ttlMs = config.limits.quoteTtlHours * 3_600_000;
  const since = new Date(deps.now.getTime() - ttlMs).toISOString();
  const cache = new Map<string, Quote[]>();
  for (const r of await cachedQuotesFor(db, [...new Set(ordered.map((i) => itemNorm(textOf(i))))], since)) {
    const k = `${r.queryNorm}|${r.storeKey}|${r.sourceId}`;
    cache.set(k, [...(cache.get(k) ?? []), toQuote(r)]);
  }
  const { empty, pending } = memoOf(db);

  const stores = listPriceStores(list.storeKeys);
  const progress: CheckProgress = [];
  const emit = () => deps.onProgress?.(progress.map((p) => ({ ...p })));
  let budget = config.limits.maxRequestsPerCheck; // real requests only: the price file and the receipts are on the phone
  const sourcesOf = (store: string) => (deps.sources ? deps.sources.filter((s) => s.stores.includes(store)) : sourcesFor(store));
  const left = new Map(ordered.map((i) => [i.id, stores.reduce((n, store) => n + sourcesOf(store).length, 0)]));
  let finished = 0;
  const add = (itemId: number, qs: Quote[]) => { if (qs.length) result.quotes.set(itemId, [...(result.quotes.get(itemId) ?? []), ...qs]); };
  const keyOf = ({ store, source, item }: Question) => `${itemNorm(textOf(item))}|${store}|${source.id}`;
  /** What was asked within the TTL: its products, or [] when nothing was found; null when it was not asked. */
  const keptOf = (q: Question): Quote[] | null => cache.get(keyOf(q)) ?? ((empty.get(keyOf(q)) ?? 0) > deps.now.getTime() ? [] : null);
  /** What is kept, else what the source answers; null when the budget has no request left (`spend`). */
  const answer = async (q: Question, spend: () => boolean): Promise<Quote[] | null> => {
    const kept = keptOf(q);
    if (kept) return kept;
    const { store, source, item } = q;
    const text = textOf(item);
    const qn = itemNorm(text);
    const key = keyOf(q);
    let ask = pending.get(key); // the same words at the same store and source (two items, two checks) are asked once
    if (!ask) {
      if (source.kind === 'app') { // the price file and the owner's receipts are read on the phone: they spend nothing
        if (!spend()) { result.skipped++; return null; }
        result.requests++;
      }
      const p = item.productId != null ? productOf.get(item.productId) : undefined;
      const at = deps.now.toISOString(); // the cache ages from when we asked, whatever date the source's data carries
      const own: Promise<Quote[]> = (async () => {
        const qs = await source.search({ text, ...(p ? { product: { name: p.name, unit: p.unit, sizeNorm: null } } : {}) }, store, { fetch: deps.fetch, now: deps.now });
        await saveQuotes(db, qs.map((q) => ({ queryNorm: qn, storeKey: store, sourceId: source.id, kind: q.kind, title: q.title, sizeNorm: q.sizeNorm, unit: q.unit, priceCents: q.priceCents, unitPriceCents: q.unitPriceCents, offerJson: q.offer ? JSON.stringify(q.offer) : null, url: q.url ?? null, fetchedAt: q.fetchedAt, cachedAt: at })));
        if (qs.length) cache.set(key, qs); else empty.set(key, deps.now.getTime() + ttlMs);
        return qs;
      })().finally(() => { if (pending.get(key) === own) pending.delete(key); }); // a later check can have asked again (askAgain)
      pending.set(key, own);
      ask = own;
    }
    return ask;
  };
  const open = new Set<Question>(); // the questions without an answer: they failed, or were not asked any more because their source had

  for (const [at, store] of stores.entries()) {
    let storeBudget = budget > 0 ? Math.max(1, Math.floor(budget / (stores.length - at))) : 0; // the rest is shared over the stores still to ask: none gets zero
    const sources = sourcesOf(store);
    const entry: CheckProgress[number] = { store, state: 'busy' };
    progress.push(entry);
    emit();
    if (!sources.length) {
      result.failed.push({ store, sourceId: '', reason: 'no source' });
      entry.state = 'failed';
      emit();
      continue;
    }
    const dead = new Map<string, 'failed' | 'none'>(); // sources that failed, or have nothing to say (no session, too old), for this store: not asked again in this round
    // Most bought item first, all its sources together.
    const tasks = ordered.flatMap((item) => sources.map((source) => ({ source, item })));
    const passLeft = new Map(ordered.map((i) => [i.id, sources.length]));
    let passDone = 0;
    deps.onPass?.(store, 0, ordered.length);
    const spend = () => { if (budget <= 0 || storeBudget <= 0) return false; budget--; storeBudget--; return true; };
    const lookup = async ({ source, item }: (typeof tasks)[number]): Promise<void> => {
      const question: Question = { store, source, item };
      if (dead.has(source.id) && !keptOf(question)) { if (dead.get(source.id) === 'failed') open.add(question); return; } // what is kept is handed on, to be judged
      try {
        add(item.id, (await answer(question, spend)) ?? []);
      } catch (e) {
        const first = !dead.has(source.id); // several in-flight asks can fail together: name it once
        const none = e instanceof PriceNotLoggedIn || e instanceof PriceTooOld;
        if (first) dead.set(source.id, none ? 'none' : 'failed');
        if (!none) open.add(question);
        if (e instanceof PriceNotLoggedIn || !first) return; // no session is silent, not an error
        if (e instanceof PriceTooOld) { log.info('prices.source too old', { source: source.id, store, days: e.days }); return; } // so are prices that stopped changing: the shop has none
        const reason = reasonOf(e); // never a URL, query word, token or body
        log.warn('prices.source failed', { source: source.id, store, reason });
        result.failed.push({ store, sourceId: source.id, reason }); // unavailable, rate limited, or anything unexpected: named once
      }
    };
    await pool(tasks, CONCURRENCY, async (task) => {
      try { await lookup(task); } finally {
        const k = passLeft.get(task.item.id)! - 1;
        passLeft.set(task.item.id, k);
        if (k === 0) deps.onPass?.(store, ++passDone, ordered.length);
        const n = left.get(task.item.id)! - 1;
        left.set(task.item.id, n);
        if (n === 0) deps.onItem?.(++finished, ordered.length, task.item.id);
      }
    });
    entry.state = result.failed.some((f) => f.store === store) ? 'failed' : 'ok';
    emit();
  }

  await askAgain();
  // The price file can be missed where the shop's own app answered: what counts there is the app.
  const missed = [...open].filter((q) => q.source.kind === 'app' || !sourcesOf(q.store).some((s) => s.kind === 'app'));
  for (const store of stores) {
    const ids = ordered.filter((i) => missed.some((q) => q.store === store && q.item.id === i.id)).map((i) => i.id);
    if (ids.length) result.unanswered[store] = ids;
  }
  return result;

  /**
   * S-21: every question that failed is asked once more, now that the other shops have had their turn (a page may have loaded by now). One
   * question per source first; only when that is answered the rest. Within what is left of the budget, and within RETRY_MS.
   */
  async function askAgain(): Promise<void> {
    const groups = new Map<string, Question[]>();
    for (const q of open) groups.set(`${q.store}|${q.source.id}`, [...(groups.get(`${q.store}|${q.source.id}`) ?? []), q]);
    if (!groups.size) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => { over = true; no(new Error('late')); }, deps.retryMs ?? RETRY_MS); });
    late.catch(() => undefined);
    const spend = () => { if (budget <= 0) return false; budget--; return true; };
    await Promise.all([...groups.values()].map(async ([one, ...rest]) => {
      let failed = false;
      const again = async (q: Question) => {
        if (failed || over) return;
        try {
          const qs = await Promise.race([answer(q, spend), late]);
          if (!qs) return;
          add(q.item.id, qs);
          open.delete(q);
        } catch { // it was named, with its reason, when it failed first
          failed = true;
          if (over) pending.delete(keyOf(q)); // it may never be answered: the next check asks again
        }
      };
      await again(one);
      await pool(rest, CONCURRENCY, again);
      if ([one, ...rest].some((q) => open.has(q))) return;
      result.failed = result.failed.filter((f) => !(f.store === one.store && f.sourceId === one.source.id));
      const entry = progress.find((p) => p.store === one.store);
      if (entry && !result.failed.some((f) => f.store === one.store)) { entry.state = 'ok'; emit(); }
    }));
    clearTimeout(timer);
  }
}

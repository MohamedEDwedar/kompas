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
export interface PriceCheckResult { quotes: Map<number, Quote[]>; failed: { store: string; sourceId: string; /** Short and safe to keep (reasonOf). */ reason: string }[]; skipped: number; requests: number; unanswered: Record<string, number[]> }
export interface PriceCheckDeps { fetch: typeof fetch; now: Date; sources?: PriceSource[]; onProgress?: (p: CheckProgress) => void; /** An item is finished when its lookup at every store has finished (answered, cached, skipped or its source dead): "7 of 12". */ onItem?: (done: number, total: number, itemId: number) => void; /** Items finished at the store being asked, out of all items; restarts at 0 for each store: the bar of the store's own pass. */ onPass?: (store: string, done: number, total: number) => void; /** How long the second round of failed questions may take, over all shops together. */ retryMs?: number }

const CONCURRENCY = 4;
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
    const dead = new Set<string>(); // sources that failed (or have no session) for this store: not asked again
    // Most bought item first, all its sources together.
    const tasks = ordered.flatMap((item) => sources.map((source) => ({ source, item })));
    const passLeft = new Map(ordered.map((i) => [i.id, sources.length]));
    let passDone = 0;
    deps.onPass?.(store, 0, ordered.length);
    const lookup = async ({ source, item }: (typeof tasks)[number]): Promise<void> => {
      if (dead.has(source.id)) return;
      const text = textOf(item);
      const qn = itemNorm(text);
      const key = `${qn}|${store}|${source.id}`;
      const hit = cache.get(key);
      if (hit) return add(item.id, hit);
      if ((empty.get(key) ?? 0) > deps.now.getTime()) return; // asked within the TTL and nothing was found
      let ask = pending.get(key); // the same words at the same store and source (two items, two checks) are asked once
      if (!ask) {
        if (source.kind === 'app') { // the price file and the owner's receipts are read on the phone: they spend nothing
          if (budget <= 0 || storeBudget <= 0) { result.skipped++; return; }
          budget--; storeBudget--; result.requests++;
        }
        const p = item.productId != null ? productOf.get(item.productId) : undefined;
        const at = deps.now.toISOString(); // the cache ages from when we asked, whatever date the source's data carries
        ask = (async () => {
          const qs = await source.search({ text, ...(p ? { product: { name: p.name, unit: p.unit, sizeNorm: null } } : {}) }, store, { fetch: deps.fetch, now: deps.now });
          await saveQuotes(db, qs.map((q) => ({ queryNorm: qn, storeKey: store, sourceId: source.id, kind: q.kind, title: q.title, sizeNorm: q.sizeNorm, unit: q.unit, priceCents: q.priceCents, unitPriceCents: q.unitPriceCents, offerJson: q.offer ? JSON.stringify(q.offer) : null, url: q.url ?? null, fetchedAt: q.fetchedAt, cachedAt: at })));
          if (qs.length) cache.set(key, qs); else empty.set(key, deps.now.getTime() + ttlMs);
          return qs;
        })().finally(() => pending.delete(key));
        pending.set(key, ask);
      }
      try {
        add(item.id, await ask);
      } catch (e) {
        const first = !dead.has(source.id); // several in-flight asks can fail together: name it once
        dead.add(source.id);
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
  return result;
}

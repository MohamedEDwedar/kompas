// Boodschappenlijst, Check prices (spec 2026-09-27): the check is a mutation that runs off the render path (never awaited on a
// tap), reports progress per store, and leaves quotes in the cache table; the page reads them back through useListPrices
// (cached quotes -> verdicts -> crossCheck -> plans), a query of its own so useListDetail's statement budget is untouched.
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Network from 'expo-network';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidate, qk } from './queryKeys';
import { usualStoreCached } from './useUsualStore';
import { getDb } from '@/data/db';
import { getList, listItems, listSignature, setListCheck, type CheckStatus, type ItemRow, type List } from '@/data/repos/shopping';
import { demoAnswer, demoCheck, demoWithdraw, demoOutcome, demoPriceModel, isPriceFrame } from '@/data/demo/listPrices';
import type { PlanKind } from '@/engine/plans';
import type { PriceKind, Quote } from '@/engine/priceTypes';
import { engineFor } from '@/integrations/ai/route';
import { priceSources } from '@/integrations/prices';
import type { PriceSource } from '@/integrations/prices/types';
import { answerProduct, withdrawAnswer } from '@/services/shopping/answers';
import { judgeEquivalence } from '@/services/shopping/equivalence';
import { refreshListBest } from '@/services/shopping/listBest';
import { noConnection, runPriceCheck, type CheckProgress } from '@/services/shopping/priceCheck';
import { cachedListQuotes, choosePlan, clearPlan, listPriceModel, type PriceModel } from '@/services/shopping/prices';
import { PRODUCT_EQUIVALENCE_TASK } from '@/services/shopping/shoppingQuestions';
import { getClock, useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { log, safeErr } from '@/lib/log';
import { useSession } from '@/state/session';
import config from '../../config/prices.json';

export interface FailedSource { store: string; sourceId: string; reason?: string; kind: PriceKind | null }
/** What the last check of a list said (kept for the session; the verdicts are in price_verdicts). */
export interface CheckInfo { failed: FailedSource[]; skipped: number; at: string; offline: boolean; /** The shops and products that were asked about (asksOf). */ asked?: string[] }
const asksOf = (list: List, items: ItemRow[]): string[] => [...list.storeKeys.map((s) => `shop ${s}`), ...items.map((i) => `item ${i.productId ?? i.text}`)];
const last = new Map<number, CheckInfo>();
// Test seam (no production caller): tests reset the per-session check memo through it.
export const forgetChecks = () => last.clear(); // tests

/** No connection at all (the phone says so): nothing is asked. Unknown (the call failing) counts as connected; the "every store failed" rule is the fallback. */
async function offlineNow(): Promise<boolean> {
  try { const n = await Network.getNetworkStateAsync(); return n.isConnected === false || n.isInternetReachable === false; } catch { return false; }
}

const kindOf = (sourceId: string): PriceKind | null => priceSources().find((s) => s.id === sourceId)?.kind ?? null;

/** What the last check of the list came to, also after a restart: what that is worth now, the shops that gave no answer about something, and when it is worth something else. */
export interface ListOutcome { status: CheckStatus; /** Every question of the check was answered. */ complete: boolean; failed: string[]; next: string | null; /** The day of the check, to tell how old a plan's prices are. */ askedOn: string | null }
/**
 * `nothing`: the shops were asked about everything on the list, as lately as prices are kept, and nothing that could be the product was found.
 * `outcome`: null before a check, and while one runs. `noKey`: products were found that nobody judged, for want of an AI key.
 */
export interface ListPrices { model: PriceModel | null; check: CheckInfo | null; nothing: boolean; outcome: ListOutcome | null; noKey: boolean }
const NONE: ListPrices = { model: null, check: null, nothing: false, outcome: null, noKey: false };

/**
 * The list's prices as the page and the sheets read them; `choose` writes the plan and regroups the list, `answer` keeps what the owner says of a
 * product that is perhaps the one. `claims`: whether anything may be called the cheapest or cheaper now. Not without a check that still stands,
 * and not while the prices are read again after a change: until then they are those of the list as it was. `frame`: the demo's prices for a
 * sheet that is opened over another page.
 */
export function useListPrices(idParam: string, enabled = true, frame: string = 'prices') {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const client = useQueryClient();
  const id = Number(idParam);
  const shown = isPriceFrame(state) ? state : frame;
  const q = useQuery({
    queryKey: [qk.listPrices, idParam, demo, demo ? shown : null], enabled, staleTime: demo ? Infinity : undefined,
    queryFn: async (): Promise<ListPrices> => {
      if (demo) return { model: demoPriceModel(shown), check: demoCheck(shown), nothing: false, outcome: demoOutcome(shown), noKey: shown === 'prices-nokey' };
      if (!Number.isInteger(id)) return NONE;
      const db = getDb();
      const list = await getList(db, id);
      if (!list) return NONE;
      const now = getClock()();
      const check = last.get(id) ?? null;
      const { items, model, last: kept, unjudged } = await listPriceModel(db, list, now, () => usualStoreCached(client, db, amsterdamDay(now)));
      const asked = check != null && !check.offline && asksOf(list, items).every((k) => check.asked?.includes(k)) && now.getTime() - Date.parse(check.at) <= config.limits.quoteTtlHours * 3_600_000;
      const outcome = kept && { status: kept.status, complete: kept.check.complete, askedOn: kept.check.fresh ? amsterdamDay(new Date(Date.parse(kept.check.fresh) - config.limits.quoteTtlHours * 3_600_000)) : null, failed: Object.keys(kept.check.failed), next: kept.status === 'stands' ? kept.check.until : kept.status === 'changed' ? kept.check.fresh ?? null : null };
      return {
        model, check, outcome, nothing: asked && !(model && [...model.items.values()].some((x) => x.best || x.asks.length)),
        noKey: unjudged && (await engineFor(db, PRODUCT_EQUIVALENCE_TASK)) !== 'classifier',
      };
    },
  });
  // The page can stay open longer than the prices hold, and past midnight.
  const next = q.data?.outcome?.next ?? null;
  useEffect(() => {
    if (!next) return undefined;
    const timer = setTimeout(() => { void client.invalidateQueries({ queryKey: [qk.listPrices, idParam] }); }, Math.max(0, Date.parse(next) - getClock()().getTime()));
    return () => clearTimeout(timer);
  }, [next, client, idParam]);
  const now = useClock();
  const claims = q.data?.outcome?.status === 'stands' && !q.isFetching && !(next && next <= now.toISOString());
  const choose = useCallback(async (kind: PlanKind) => {
    if (demo) { useSession.setState({ state: 'plan' }); return; }
    const model = q.data?.model;
    if (!model) return;
    try { await choosePlan(getDb(), id, kind, model, getClock()()); } finally { await invalidate(client, 'listEdit'); }
  }, [demo, q.data, id, client]);
  /** "Back to prices". */
  const unchoose = useCallback(async () => {
    if (demo) { useSession.setState({ state: 'prices' }); return; }
    try { await clearPlan(getDb(), id, getClock()()); } finally { await invalidate(client, 'listEdit'); }
  }, [demo, id, client]);
  /** "This is it" or "Not this" about a product found for an item; `wanted` is what the item is called there. What it returns takes it back. */
  const answer = useCallback(async (item: { id: number; wanted: string }, quote: Quote, yes: boolean): Promise<() => Promise<void>> => {
    const read = () => (demo ? client.invalidateQueries({ queryKey: [qk.listPrices] }) : invalidate(client, 'priceCheck'));
    const undo = demo ? demoAnswer(item.id, quote, yes) : await answerProduct(getDb(), item.wanted, quote, yes, getClock()());
    await read();
    return async () => { try { await undo(); } finally { await read(); } };
  }, [demo, client]);
  /** "Change" on an answered product: what the owner said of it is forgotten. */
  const withdraw = useCallback(async (item: { id: number; wanted: string }, quote: Quote): Promise<void> => {
    if (demo) demoWithdraw(item.id, quote); else await withdrawAnswer(getDb(), item.wanted, quote, getClock()());
    await (demo ? client.invalidateQueries({ queryKey: [qk.listPrices] }) : invalidate(client, 'priceCheck'));
  }, [demo, client]);
  return { ...(q.data ?? NONE), /** Whether the kept prices and outcome were read at all. */ read: !q.isPending, claims, choose, unchoose, answer, withdraw };
}

const IDLE: CheckProgress = [];
const REFRESH_MS = 500;

/** Check prices. `sources` is for tests (fake sources); a second tap while a check runs starts nothing. */
export function usePriceCheck(idParam: string, o: { sources?: PriceSource[] } = {}) {
  const demo = useSession((s) => s.demo);
  const client = useQueryClient();
  const id = Number(idParam);
  const [progress, setProgress] = useState<CheckProgress>(IDLE);
  const [step, setStep] = useState({ done: 0, total: 0 });
  const [doneIds, setDoneIds] = useState<ReadonlySet<number>>(new Set());
  const refresh = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRefresh = useRef(0);
  const busy = useRef(false);
  const m = useMutation({
    mutationFn: async () => {
      const db = getDb();
      const now = getClock()();
      if (await offlineNow()) { // the offline frame at once, no requests
        last.set(id, { failed: [], skipped: 0, at: now.toISOString(), offline: true });
        return { quotes: new Map(), failed: [], skipped: 0, requests: 0, unanswered: {} };
      }
      const list = await getList(db, id);
      const sig = list ? await listSignature(db, list) : undefined; // before the first question
      const asked = list ? asksOf(list, await listItems(db, id)) : [];
      // from here on the prices of the check before are being replaced: no shop is named until this one has ended, on the Shopping page either
      await setListCheck(db, id, null);
      void invalidate(client, ['lists'], [qk.listDetail, qk.listSuggestions, qk.marker]);
      let latest: CheckProgress = [];
      const r = await runPriceCheck(db, id, { fetch: globalThis.fetch, now, sources: o.sources, onProgress: (p) => { latest = p; setProgress(p); }, onPass: (_store, done, total) => setStep({ done, total }),
        onItem: (_done, _total, itemId) => {
        setDoneIds((ids) => new Set(ids).add(itemId));
        // the prices of finished items show while the rest is asked: re-read at most every 500 ms, driven by finished items only
        const wait = REFRESH_MS - (Date.now() - lastRefresh.current);
        if (wait <= 0) { lastRefresh.current = Date.now(); void invalidate(client, 'listPrices'); }
        else refresh.current ??= setTimeout(() => { refresh.current = null; lastRefresh.current = Date.now(); void invalidate(client, 'listPrices'); }, wait);
      } });
      const { wanted } = await cachedListQuotes(db, id, now);
      await judgeEquivalence(db, wanted, r.quotes, { fetch: globalThis.fetch }); // the verdicts are kept in price_verdicts
      const failed = r.failed.map((f) => ({ ...f, kind: kindOf(f.sourceId) }));
      // No shop's app gave an answer, and one of them for want of a connection: the cached prices stand and the screen says so. An app that
      // failed for another reason (refused, a page that is not loaded yet) is named instead. Only a shop with an app can tell: the price file
      // fails for every shop without a copy and off Wi-Fi, and the owner's receipts never do.
      const apps = latest.filter((p) => (o.sources ?? priceSources()).some((s) => s.kind === 'app' && s.stores.includes(p.store)));
      const offline = apps.length > 0 && apps.every((p) => failed.some((f) => f.store === p.store && f.sourceId !== '' && f.kind !== 'file'))
        && failed.some((f) => f.kind !== 'file' && noConnection(f.reason));
      last.set(id, { failed, skipped: r.skipped, at: now.toISOString(), offline, asked });
      // The check itself is done: when its outcome cannot be kept, the older one must not stay either.
      await refreshListBest(db, id, now, { complete: r.skipped === 0 && !Object.keys(r.unanswered).length, failed: r.unanswered }, sig)
        .catch(async (e) => { log.warn('priceCheck: outcome not kept', safeErr(e)); await setListCheck(db, id, null).catch(() => undefined); });
      // The plan that was chosen is made of older prices ("Check again" under an old plan): the owner sees the new ones and chooses again. The shops of a plan are
      // not shared, so only they tell that it was chosen here: which plan it is, is shared, and another phone of the household can set or clear that.
      if (!offline && r.quotes.size && (await listItems(db, id)).some((i) => i.plannedStore != null)) await clearPlan(db, id, now);
      return { ...r, failed };
    },
    onSettled: () => { if (refresh.current) { clearTimeout(refresh.current); refresh.current = null; } return invalidate(client, 'priceCheck'); },
    onError: (e) => log.error('priceCheck failed', safeErr(e)),
  });
  const start = useCallback(() => {
    if (busy.current) return;
    if (demo) { // the prototype's own motion: the checking frame for a moment, then the prices
      busy.current = true;
      useSession.setState({ state: 'checking' });
      setTimeout(() => { busy.current = false; if (useSession.getState().state === 'checking') useSession.setState({ state: 'prices' }); }, 1800);
      return;
    }
    busy.current = true;
    setProgress(IDLE);
    setStep({ done: 0, total: 0 });
    setDoneIds(new Set());
    m.mutate(undefined, { onSettled: () => { busy.current = false; } });
  }, [demo, m]);
  const info = m.data;
  return { start, progress, step, doneIds, running: m.isPending, failed: info?.failed ?? [], skipped: info?.skipped ?? 0, error: m.error as Error | null };
}

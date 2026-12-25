import * as Network from 'expo-network';
import { z } from 'zod';
import { amsterdamDay, daysBetween } from '@/lib/dateMath';
import config from '../../../../../config/prices.json';
import { PriceSourceUnavailable, PriceTooOld, type PriceDeps, type PriceQuery, type PriceSource, type Quote } from '../../types';
import { documentFileStore, type FileStore } from './file';
import { getJson, words } from '../common';
import { compactOf, indexOf, storedOf, type Index, type Row, type Stored } from './parse';

// The public price file (docs/stores.md): one file, downloaded whole on Wi-Fi at most once a day and searched on the phone. It holds no
// dates, and most of its shops have not changed for months, so two things are kept honest here: only the shops of config `checkjebon.shops`
// count, and a price carries the day since which its shop has these prices. Past `fileMaxAgeDays` a shop has no price (PriceTooOld).
const MAX_QUOTES = 10;
export interface CheckjebonDeps { fs: FileStore; network: () => Promise<{ wifi: boolean }>; /** The shops of the file whose rows count (config/prices.json). */ shops: string[] }
const realNetwork = async () => ({ wifi: (await Network.getNetworkStateAsync()).type === Network.NetworkStateType.WIFI });

const Commits = z.array(z.object({ commit: z.object({ committer: z.object({ date: z.string() }) }) })).min(1);
const DATE_WAIT_MS = 10_000; // React Native sets no time limit, and the check waits on this answer
/** When the file was last changed at its source, asked of the repository (it says nothing about the owner). Null: no answer (offline, too
 * late, over the 60 questions an hour), or a day that is still to come for this phone's clock. */
async function changedAtSource(d: PriceDeps): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('late')), DATE_WAIT_MS); });
  try {
    const at = Date.parse((await Promise.race([getJson(d.fetch, config.checkjebon.datesUrl, {}, Commits), late]))[0].commit.committer.date);
    return at <= d.now.getTime() ? new Date(at).toISOString() : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

export function createCheckjebonSource(deps?: Partial<CheckjebonDeps>): PriceSource {
  const fs = deps?.fs ?? documentFileStore();
  const network = deps?.network ?? realNetwork;
  const shops = deps?.shops ?? config.checkjebon.shops;
  type Loaded = Pick<Stored, 'etag' | 'shops' | 'dated'> & { index: Index; askedAt: string };
  let current: Loaded | null = null;
  let pending: Promise<Loaded> | null = null;
  let failure: { error: PriceSourceUnavailable; at: number } | null = null; // a failed download is not retried for fileRetryMinutes

  async function load(d: PriceDeps): Promise<Loaded> {
    if (!current) {
      const saved = await fs.read();
      // The stored file is the compact form; the index is built in chunks that yield, once per process.
      if (saved) { try { const s = storedOf(saved.text); current = { index: await indexOf(s), etag: s.etag, shops: s.shops, dated: s.dated, askedAt: saved.fetchedAt }; } catch { /* corrupt or old: re-download below */ } }
    }
    const age = current ? d.now.getTime() - Date.parse(current.askedAt) : Infinity;
    if (current && age >= 0 && age <= config.limits.fileTtlHours * 3_600_000) return current; // below 0: the phone's clock was ahead
    if (!(await network()).wifi) {
      if (current) return current; // off Wi-Fi the old file answers, with the days its prices have
      throw new PriceSourceUnavailable('no price file yet and not on Wi-Fi');
    }
    if (failure && d.now.getTime() - failure.at < config.limits.fileRetryMinutes * 60_000) { if (current) return current; throw failure.error; }
    try {
      return (current = await refresh(d, current));
    } catch (e) {
      failure = { error: e instanceof PriceSourceUnavailable ? e : new PriceSourceUnavailable('price file download failed'), at: d.now.getTime() };
      if (current) return current;
      throw failure.error;
    }
  }

  /** Asks for the file; nothing is written before the answer is read and holds a shop that counts. */
  async function refresh(d: PriceDeps, old: Loaded | null): Promise<Loaded> {
    const askedAt = d.now.toISOString();
    // Only a copy made for every shop asked for can stand for "nothing changed": a shop added to the config was not looked for yet.
    const etag = old && shops.every((s) => old.shops.includes(s)) ? old.etag : null;
    const res = await d.fetch(config.checkjebon.url, etag ? { headers: { 'If-None-Match': etag } } : undefined);
    const same = res.status === 304 && old != null;
    if (same && old.dated) { await fs.touch(askedAt); return { ...old, askedAt }; }
    if (!same && !res.ok) throw new PriceSourceUnavailable(`price file HTTP ${res.status}`);
    const file = same ? null : await compactOf(await res.text(), shops);
    const date = await changedAtSource(d);
    const known = date ?? askedAt;
    const saved = old ? await fs.read() : null;
    const before = saved ? storedOf(saved.text).chains : [];
    // A shop with the same prices keeps its day; so does one of which the new file has no readable row, with the prices it had.
    const chains = !file ? before : [
      ...file.map((c) => ({ ...c, changedAt: before.find((b) => b.id === c.id && b.sum === c.sum)?.changedAt ?? known })),
      ...before.filter((b) => shops.includes(b.id) && !file.some((c) => c.id === b.id)),
    ];
    // No price is younger than the file it stands in: that puts a day right for which the download stood in, or a clock that was ahead.
    const stored: Stored = { v: 3, etag: same ? old.etag : res.headers.get('etag'), shops, dated: date != null, chains: chains.map((c) => (c.changedAt > known ? { ...c, changedAt: known } : c)) };
    const index = await indexOf(stored); // the index comes from this one parse; the compact text is only written
    await fs.write(JSON.stringify(stored), askedAt);
    return { index, etag: stored.etag, shops, dated: stored.dated, askedAt };
  }

  return {
    id: 'checkjebon',
    kind: 'file',
    stores: shops,
    async search(q: PriceQuery, store: string, d: PriceDeps): Promise<Quote[]> {
      const { index } = await (pending ??= load(d).finally(() => { pending = null; }));
      const chain = index.get(store);
      const tokens = words(q.text);
      if (!chain || !tokens.length) return [];
      const days = daysBetween(amsterdamDay(new Date(chain.changedAt)), amsterdamDay(d.now));
      if (days > config.limits.fileMaxAgeDays) throw new PriceTooOld(days);
      const lists = tokens.map((t) => chain.words.get(t));
      if (lists.some((l) => !l)) return [];
      const smallest = (lists as Row[][]).reduce((a, b) => (b.length < a.length ? b : a));
      const want = q.product?.unit ?? null;
      const rank = (r: Row) => (want && r.unit === want ? 0 : 1);
      return smallest
        .filter((r) => tokens.every((t) => r.words.includes(t)))
        .sort((a, b) => rank(a) - rank(b) || a.words.length - b.words.length || a.cents - b.cents)
        .slice(0, MAX_QUOTES)
        .map((r) => ({
          store, title: r.name, sizeNorm: r.size, unit: r.unit, priceCents: r.cents,
          unitPriceCents: r.size ? Math.round(r.cents / r.size) : null,
          kind: 'file' as const, sourceId: 'checkjebon', fetchedAt: chain.changedAt, url: chain.url + r.link,
        }));
    },
  };
}

export const source = createCheckjebonSource();

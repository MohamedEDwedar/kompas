import * as Network from 'expo-network';
import { z } from 'zod';
import { amsterdamDay, daysBetween } from '@/lib/dateMath';
import config from '../../../../../config/prices.json';
import { PriceSourceUnavailable, PriceTooOld, type PriceDeps, type PriceQuery, type PriceSource, type Quote } from '../../types';
import { documentFileStore, type FileStore } from './file';
import { getJson, words } from '../common';
import { compactOf, indexOf, storedOf, type Compact, type Index, type Row, type Stored } from './parse';

// The public price file (docs/stores.md): one file, downloaded whole on Wi-Fi at most once a day and searched on the phone. It holds no
// dates, and most of its shops have not changed for months, so two things are kept honest here: only the shops of config `checkjebon.shops`
// count, and a price carries the day since which its shop has these prices. Past `fileMaxAgeDays` a shop has no price (PriceTooOld).
const MAX_QUOTES = 10;
export interface CheckjebonDeps { fs: FileStore; network: () => Promise<{ wifi: boolean }>; /** The shops of the file whose rows count (config/prices.json). */ shops: string[] }
const realNetwork = async () => ({ wifi: (await Network.getNetworkStateAsync()).type === Network.NetworkStateType.WIFI });

const Commits = z.array(z.object({ commit: z.object({ committer: z.object({ date: z.string() }) }) })).min(1);
/** When the file was last changed at its source, asked of the repository (it says nothing about the owner). No answer: now, the moment of the download. */
async function changedAtSource(d: PriceDeps): Promise<string> {
  try {
    const at = Date.parse((await getJson(d.fetch, config.checkjebon.datesUrl, {}, Commits))[0].commit.committer.date);
    if (at <= d.now.getTime()) return new Date(at).toISOString();
  } catch { /* offline, or over the 60 questions an hour */ }
  return d.now.toISOString();
}

export function createCheckjebonSource(deps?: Partial<CheckjebonDeps>): PriceSource {
  const fs = deps?.fs ?? documentFileStore();
  const network = deps?.network ?? realNetwork;
  const shops = deps?.shops ?? config.checkjebon.shops;
  type Loaded = { index: Index; etag: string | null; shops: readonly string[]; askedAt: string };
  let current: Loaded | null = null;
  let pending: Promise<Loaded> | null = null;
  let failure: { error: PriceSourceUnavailable; at: number } | null = null; // a failed download is not retried for fileRetryMinutes

  async function load(d: PriceDeps): Promise<Loaded> {
    if (!current) {
      const saved = await fs.read();
      // The stored file is the compact form; the index is built in chunks that yield, once per process.
      if (saved) { try { const s = storedOf(saved.text); current = { index: await indexOf(s), etag: s.etag, shops: s.shops, askedAt: saved.fetchedAt }; } catch { /* corrupt or old: re-download below */ } }
    }
    const age = current ? d.now.getTime() - Date.parse(current.askedAt) : Infinity;
    if (current && age <= config.limits.fileTtlHours * 3_600_000) return current;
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
    if (res.status === 304 && old) { await fs.touch(askedAt); return { ...old, askedAt }; }
    if (!res.ok) throw new PriceSourceUnavailable(`price file HTTP ${res.status}`);
    const chains = await compactOf(await res.text(), shops);
    const fileDate = await changedAtSource(d);
    const dated = chains.map((c) => { const was = old?.index.get(c.id); return { ...c, changedAt: was?.sum === c.sum ? was.changedAt : fileDate }; });
    const stored: Stored = { v: 2, etag: res.headers.get('etag'), shops, chains: [...dated, ...(await gone(chains, old))] };
    const index = await indexOf(stored); // the index comes from this one parse; the compact text is only written
    await fs.write(JSON.stringify(stored), askedAt);
    return { index, etag: stored.etag, shops, askedAt };
  }

  /** The shops of the stored copy of which the new file has no readable row: they keep the prices they had, and their day. */
  async function gone(chains: Compact[], old: Loaded | null): Promise<Stored['chains']> {
    const lost = shops.filter((s) => old?.index.has(s) && !chains.some((c) => c.id === s));
    const saved = lost.length ? await fs.read() : null;
    return saved ? storedOf(saved.text).chains.filter((c) => lost.includes(c.id)) : [];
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

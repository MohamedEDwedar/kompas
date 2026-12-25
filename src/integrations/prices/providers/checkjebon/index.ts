import * as Network from 'expo-network';
import config from '../../../../../config/prices.json';
import { priceStoreIds } from '../../chains';
import { PriceSourceUnavailable, type PriceDeps, type PriceQuery, type PriceSource, type Quote } from '../../types';
import { documentFileStore, type FileStore } from './file';
import { words } from '../common';
import { buildIndex, compactOf, indexOf, type Index, type Row } from './parse';

const MAX_QUOTES = 10;
export interface CheckjebonDeps { fs: FileStore; network: () => Promise<{ wifi: boolean }>; /** The shops of the file whose rows count (config/prices.json). */ shops: string[] }
const realNetwork = async () => ({ wifi: (await Network.getNetworkStateAsync()).type === Network.NetworkStateType.WIFI });

export function createCheckjebonSource(deps?: Partial<CheckjebonDeps>): PriceSource {
  const fs = deps?.fs ?? documentFileStore();
  const network = deps?.network ?? realNetwork;
  type Loaded = { index: Index; fetchedAt: string };
  let current: Loaded | null = null;
  let pending: Promise<Loaded> | null = null;
  let failure: { error: PriceSourceUnavailable; at: number } | null = null; // a failed download is not retried for fileRetryMinutes

  async function load(d: PriceDeps): Promise<Loaded> {
    if (!current) {
      const saved = await fs.read();
      // The stored file is the compact form; the index is built in chunks that yield, once per process.
      if (saved) { try { current = { index: await buildIndex(saved.text), fetchedAt: saved.fetchedAt }; } catch { /* corrupt: re-download below */ } }
    }
    const age = current ? d.now.getTime() - Date.parse(current.fetchedAt) : Infinity;
    if (current && age <= config.limits.fileTtlHours * 3_600_000) return current;
    if (!(await network()).wifi) {
      if (current) return current; // off Wi-Fi the old file answers, dated its own fetch time
      throw new PriceSourceUnavailable('no price file yet and not on Wi-Fi');
    }
    if (failure && d.now.getTime() - failure.at < config.limits.fileRetryMinutes * 60_000) { if (current) return current; throw failure.error; }
    try {
      const res = await d.fetch(config.checkjebon.url);
      if (!res.ok) throw new PriceSourceUnavailable(`price file HTTP ${res.status}`);
      const compact = compactOf(await res.text()); // a malformed file throws here, before anything is written
      const index = await indexOf(compact); // the index comes from this one parse; the compact text is only written
      const fetchedAt = d.now.toISOString();
      await fs.write(JSON.stringify(compact), fetchedAt);
      return (current = { index, fetchedAt });
    } catch (e) {
      failure = { error: e instanceof PriceSourceUnavailable ? e : new PriceSourceUnavailable('price file download failed'), at: d.now.getTime() };
      if (current) return current;
      throw failure.error;
    }
  }

  return {
    id: 'checkjebon',
    kind: 'file',
    // Every store a name can map to; a chain absent from the file just answers with no quotes.
    get stores() { return priceStoreIds(); },
    async search(q: PriceQuery, store: string, d: PriceDeps): Promise<Quote[]> {
      const { index, fetchedAt } = await (pending ??= load(d).finally(() => { pending = null; }));
      const chain = index.get(store);
      const tokens = words(q.text);
      if (!chain || !tokens.length) return [];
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
          kind: 'file' as const, sourceId: 'checkjebon', fetchedAt, url: chain.url + r.link,
        }));
    },
  };
}

export const source = createCheckjebonSource();

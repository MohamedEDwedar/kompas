import { log } from '@/lib/log';
import { priceStoreOf } from '../../chains';
import { PriceSourceUnavailable } from '../../types';
import { productSize, words } from '../common';

// The public file is `[{ n: chainId, c: label, u: productUrlBase, d: [{ n: name, l: link, p: euros, s: sizeText }] }]`
// (recorded in tests/fixtures/prices/checkjebon, see docs/stores.md). It holds no dates. Only the shops asked for are kept.
export interface Row { name: string; cents: number; size: number | null; unit: 'kg' | 'l' | 'pc' | null; link: string; words: string[] }
export interface Chain { url: string; sum: string; changedAt: string; words: Map<string, Row[]> }
export type Index = Map<string, Chain>;

type CompactRow = [name: string, cents: number, size: number | null, unit: Row['unit'], link: string];
/** One shop's rows. `sum`: how many there are and a checksum of their links and prices, in whatever order: the same sum means that no price changed. */
export interface Compact { id: string; url: string; sum: string; rows: CompactRow[] }
/** What is stored on disk instead of the raw ~10 MB file: per shop its rows and since when it has those prices. A copy without this
 * `v` counts as none. Raise it when a row is read in another way: while the file stays the same, the stored rows are not read again. */
export interface Stored { v: 2; etag: string | null; /** The shops it was made for, in the file or not. */ shops: readonly string[]; /** False while the day of the file is not known: the moment of the download stands in. */ dated: boolean; chains: (Compact & { changedAt: string })[] }

const CHUNK = 2000;
/** Lets the event loop go on (asked for after every CHUNK rows), so a tap is not held up. */
const pause = () => new Promise<void>((r) => setTimeout(r, 0));

/** FNV-1a, 32 bits. */
const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** The raw public file -> the rows of `shops`. Throws PriceSourceUnavailable when it is not the expected array or holds none of these
 * shops (a changed format must not pass for an empty file); a row that is not {n: string, l: string, p: number} is skipped (one bad row
 * of a community file must not kill the whole source). */
export async function compactOf(text: string, shops: readonly string[]): Promise<Compact[]> {
  const start = Date.now();
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new PriceSourceUnavailable('price file is not JSON'); }
  const ms = Date.now() - start; // the one block that cannot make way
  if (!Array.isArray(raw)) throw new PriceSourceUnavailable('price file is not an array');
  const byId = new Map<string, Compact & { total: number }>();
  let n = 0;
  for (const c of raw as { n?: string; c?: string; u?: string; d?: ({ n?: unknown; l?: unknown; p?: unknown; s?: string } | null)[] }[]) {
    const id = priceStoreOf(c?.c ?? '') ?? priceStoreOf(c?.n ?? '');
    if (!id || !shops.includes(id) || !Array.isArray(c.d)) continue;
    const chain = byId.get(id) ?? { id, url: c.u ?? '', sum: '', rows: [], total: 0 };
    byId.set(id, chain);
    for (const p of c.d) {
      if (++n % CHUNK === 0) await pause();
      if (typeof p?.n !== 'string' || typeof p.l !== 'string' || typeof p.p !== 'number' || !(p.p > 0)) continue;
      const { sizeNorm, unit } = productSize(p.n, p.s);
      const cents = Math.round(p.p * 100);
      chain.rows.push([p.n, cents, sizeNorm, unit, p.l]);
      chain.total = (chain.total + hash(`${p.l}|${cents}`)) >>> 0;
    }
  }
  const found = [...byId.values()].filter((c) => c.rows.length).map(({ total, ...c }) => ({ ...c, sum: `${c.rows.length}:${total}` }));
  log.info('prices.file parsed', { ms, rows: found.reduce((a, c) => a + c.rows.length, 0) });
  if (!found.length) throw new PriceSourceUnavailable('price file has no known shop');
  return found;
}

/** The stored text, read. Throws when it is damaged, or from before a shop's prices had a day. */
export function storedOf(text: string): Stored {
  let data: Stored | null;
  try { data = JSON.parse(text); } catch { data = null; }
  if (data?.v !== 2 || !Array.isArray(data.chains)) throw new PriceSourceUnavailable('stored price file is corrupt or old');
  return data;
}

/** The stored form -> the word index. */
export async function indexOf(data: Stored): Promise<Index> {
  const index: Index = new Map();
  let n = 0;
  for (const c of data.chains) {
    const chain: Chain = { url: c.url, sum: c.sum, changedAt: c.changedAt, words: new Map<string, Row[]>() };
    index.set(c.id, chain);
    for (const [name, cents, size, unit, link] of c.rows) {
      const row: Row = { name, cents, size, unit, link, words: words(name) };
      for (const w of row.words) { const l = chain.words.get(w); if (l) l.push(row); else chain.words.set(w, [row]); }
      if (++n % CHUNK === 0) await pause();
    }
  }
  return index;
}

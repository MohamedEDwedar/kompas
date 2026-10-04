import { priceStoreOf } from '../../chains';
import { PriceSourceUnavailable } from '../../types';
import { parseSize, words } from '../common';

// The public file is `[{ n: chainId, c: label, u: productUrlBase, d: [{ n: name, l: link, p: euros, s: sizeText }] }]`
// (recorded in tests/fixtures/prices/checkjebon, see docs/stores.md). Chains that map to no known store are dropped.
export interface Row { name: string; cents: number; size: number | null; unit: 'kg' | 'l' | 'pc' | null; link: string; words: string[] }
export interface Chain { url: string; words: Map<string, Row[]> }
export type Index = Map<string, Chain>;

// What is stored on disk instead of the raw ~10 MB file: only known chains, only what the index needs.
type CompactRow = [name: string, cents: number, size: number | null, unit: Row['unit'], link: string];
export interface Compact { chains: { id: string; url: string; rows: CompactRow[] }[] }

/** The raw public file -> the compact form. Throws PriceSourceUnavailable when it is not the expected array; a row that is not
 * {n: string, l: string, p: number} is skipped (one bad row of a community file must not kill the whole source). */
export function compactOf(text: string): Compact {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new PriceSourceUnavailable('price file is not JSON'); }
  if (!Array.isArray(raw)) throw new PriceSourceUnavailable('price file is not an array');
  const byId = new Map<string, Compact['chains'][number]>();
  for (const c of raw as { n?: string; c?: string; u?: string; d?: ({ n?: unknown; l?: unknown; p?: unknown; s?: string } | null)[] }[]) {
    const id = priceStoreOf(c?.c ?? '') ?? priceStoreOf(c?.n ?? '');
    if (!id || !Array.isArray(c.d)) continue;
    const chain = byId.get(id) ?? { id, url: c.u ?? '', rows: [] };
    byId.set(id, chain);
    for (const p of c.d) {
      if (typeof p?.n !== 'string' || typeof p.l !== 'string' || typeof p.p !== 'number' || !(p.p > 0)) continue;
      const { sizeNorm, unit } = parseSize(p.s);
      chain.rows.push([p.n, Math.round(p.p * 100), sizeNorm, unit, p.l]);
    }
  }
  return { chains: [...byId.values()] };
}

/** What is written to disk. */
export const toCompact = (text: string): string => JSON.stringify(compactOf(text));

const CHUNK = 2000;
/** The stored compact text -> the word index. */
export async function buildIndex(compact: string): Promise<Index> {
  let data: Compact;
  try { data = JSON.parse(compact); } catch { throw new PriceSourceUnavailable('stored price file is corrupt'); }
  return indexOf(data);
}

/** The compact form -> the word index, yielding to the event loop every CHUNK rows so the UI never freezes. */
export async function indexOf(data: Compact): Promise<Index> {
  if (!data || !Array.isArray(data.chains)) throw new PriceSourceUnavailable('stored price file is corrupt');
  const index: Index = new Map();
  let n = 0;
  for (const c of data.chains) {
    const chain: Chain = { url: c.url, words: new Map<string, Row[]>() };
    index.set(c.id, chain);
    for (const [name, cents, size, unit, link] of c.rows) {
      const row: Row = { name, cents, size, unit, link, words: words(name) };
      for (const w of row.words) { const l = chain.words.get(w); if (l) l.push(row); else chain.words.set(w, [row]); }
      if (++n % CHUNK === 0) await new Promise((r) => setTimeout(r, 0));
    }
  }
  return index;
}

import { priceStoreOf } from '../../chains';
import { PriceSourceUnavailable } from '../../types';

// The public file is `[{ n: chainId, c: label, u: productUrlBase, d: [{ n: name, l: link, p: euros, s: sizeText }] }]`
// (recorded in tests/fixtures/prices/checkjebon, see docs/stores.md). Chains that map to no known store are dropped.
export interface Row { name: string; cents: number; size: number | null; unit: 'kg' | 'l' | 'pc' | null; link: string; words: string[] }
export interface Chain { url: string; words: Map<string, Row[]> }
export type Index = Map<string, Chain>;

export const words = (text: string): string[] =>
  [...new Set(text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))];

const UNITS: Record<string, ['kg' | 'l' | 'pc', number]> = {
  g: ['kg', 0.001], gr: ['kg', 0.001], gram: ['kg', 0.001], kg: ['kg', 1], kilo: ['kg', 1], kilogram: ['kg', 1],
  ml: ['l', 0.001], milliliter: ['l', 0.001], cl: ['l', 0.01], l: ['l', 1], liter: ['l', 1],
  st: ['pc', 1], stuk: ['pc', 1], stuks: ['pc', 1],
};
/** "1 l", "0,75 l", "500 g", "6 stuks", "Per 350 g", "3 x 200 ml", "per stuk", "ca 400 g" -> size in kg / l / pieces. */
export function parseSize(text: string): { size: number | null; unit: 'kg' | 'l' | 'pc' | null } {
  const t = text.trim().toLowerCase();
  if (/^(per\s+)?stuks?$/.test(t)) return { size: 1, unit: 'pc' };
  const m = /^(?:ca\.?\s*|per\s+)?(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*([a-z]+)$/.exec(t);
  const u = m && UNITS[m[3]];
  if (!m || !u) return { size: null, unit: null };
  const size = Number(m[2].replace(',', '.')) * (m[1] ? Number(m[1]) : 1) * u[1];
  return size > 0 ? { size: Math.round(size * 1e6) / 1e6, unit: u[0] } : { size: null, unit: null };
}

export function parseFile(text: string): Index {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new PriceSourceUnavailable('price file is not JSON'); }
  if (!Array.isArray(raw)) throw new PriceSourceUnavailable('price file is not an array');
  const index: Index = new Map();
  for (const c of raw as { n?: string; c?: string; u?: string; d?: { n: string; l: string; p: number; s?: string }[] }[]) {
    const id = priceStoreOf(c.c ?? '') ?? priceStoreOf(c.n ?? '');
    if (!id || !Array.isArray(c.d)) continue;
    const chain = index.get(id) ?? { url: c.u ?? '', words: new Map<string, Row[]>() };
    index.set(id, chain);
    for (const p of c.d) {
      if (!(p.p > 0)) continue;
      const { size, unit } = parseSize(p.s ?? '');
      const row: Row = { name: p.n, cents: Math.round(p.p * 100), size, unit, link: p.l, words: words(p.n) };
      for (const w of row.words) { const l = chain.words.get(w); if (l) l.push(row); else chain.words.set(w, [row]); }
    }
  }
  return index;
}

import { amsterdamDay } from '@/lib/dateMath';
import type { ZodType } from 'zod';
import { PriceRateLimited, PriceSourceUnavailable, type Quote } from '../types';

type Size = { sizeNorm: number | null; unit: Quote['unit'] };

/** The distinct lowercase letters-and-digits words of a text, accents removed ("Crème fraîche 200g" -> creme, fraiche, 200g). */
export const words = (text: string): string[] =>
  [...new Set(text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))];

const UNITS: Record<string, ['kg' | 'l' | 'pc', number]> = {
  g: ['kg', 0.001], gr: ['kg', 0.001], grm: ['kg', 0.001], gram: ['kg', 0.001], kg: ['kg', 1], kilo: ['kg', 1], kilogram: ['kg', 1],
  ml: ['l', 0.001], milliliter: ['l', 0.001], mililiters: ['l', 0.001], cl: ['l', 0.01], centiliter: ['l', 0.01], l: ['l', 1], liter: ['l', 1], liters: ['l', 1],
  st: ['pc', 1], stuk: ['pc', 1], stuks: ['pc', 1],
};
// What is counted in a pack: 8 rolls and 16 rolls are not the same pack.
const COUNTED = ['rol', 'rollen', 'wasbeurt', 'wasbeurten', 'tablet', 'tabletten', 'tabs', 'capsule', 'capsules', 'cups', 'pads', 'zakje', 'zakjes', 'sachets', 'plak', 'plakken', 'plakje', 'plakjes', 'doekjes', 'zakken'];
for (const w of COUNTED) UNITS[w] = ['pc', 1];
/** "500 g" -> 0.5 kg, "1,5 l", "12 x 0,33 l", "ca. 1006 g", "per stuk", "Per kilo", "8 rollen" -> 8 pieces; anything else ("Tros"): no size. */
export function parseSize(text?: string | null): Size {
  const t = (text ?? '').replace(/\.\s*$/, '').trim().toLowerCase();
  const none: Size = { sizeNorm: null, unit: null };
  if (/^(per\s+)?stuks?$/.test(t)) return { sizeNorm: 1, unit: 'pc' };
  if (/^per\s+(kilo|kg)$/.test(t)) return { sizeNorm: 1, unit: 'kg' };
  if (t === 'halve kilo') return { sizeNorm: 0.5, unit: 'kg' };
  const m = /^(?:ca\.?\s*|per\s+)?(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*([a-z]+)$/.exec(t);
  const u = m && UNITS[m[3]];
  if (!m || !u) return none;
  const size = Number(m[2].replace(',', '.')) * (m[1] ? Number(m[1]) : 1) * u[1];
  return size > 0 ? { sizeNorm: Math.round(size * 1e6) / 1e6, unit: u[0] } : none;
}

const TAIL = new RegExp(String.raw`((?:ca\.?\s*)?(?:\d+\s*x\s*)?\d+(?:[.,]\d+)?\s*(?:kg|gr|gram|g|kilo|ml|cl|liter|l|stuks?|${COUNTED.join('|')}))\s*$`, 'i');
/** A store that keeps the size apart from the title: a multipack in the title ("6 x 200 ml") beats the single unit in the
 * subtitle, otherwise the subtitle, then a size at the end of the title ("Kipfilet 800 g"). */
export function productSize(title: string, subtitle?: string | null): Size {
  const tail = parseSize(TAIL.exec(title)?.[1]);
  if (tail.sizeNorm && /\dx|\d\s+x\s/i.test(TAIL.exec(title)![1])) return tail;
  const sub = parseSize(subtitle);
  return sub.sizeNorm ? sub : tail;
}

export interface Md { d: number; m: number }
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
/** A Dutch month abbreviation ("okt") -> 1..12, or null. */
export const monthOf = (s: string): number | null => { const i = MONTHS.indexOf(s.trim().toLowerCase().slice(0, 3)); return i < 0 ? null : i + 1; };

const iso = (y: number, { d, m }: Md) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const at = (y: number, { d, m }: Md) => Date.UTC(y, m - 1, d);
/** Dates the store gives without a year: the end is the year nearest today, the start the latest year that is not after the
 * end (a deal running 7 Jan to 29 Dec), or the nearest year when there is no end. */
export function resolveDays(start: Md | null, end: Md | null, now: Date): { from: string | null; until: string | null } {
  const [y, mo, da] = amsterdamDay(now).split('-').map(Number);
  const today = Date.UTC(y, mo - 1, da);
  const nearest = (x: Md) => [y - 1, y, y + 1].reduce((a, b) => (Math.abs(at(b, x) - today) < Math.abs(at(a, x) - today) ? b : a));
  const endY = end ? nearest(end) : null;
  const startY = !start ? null : endY == null ? nearest(start) : at(endY, start) > at(endY, end!) ? endY - 1 : endY;
  return { from: start && startY != null ? iso(startY, start) : null, until: end && endY != null ? iso(endY, end) : null };
}

/** Every query word is a title word, or (4+ letters) the start or end of one: "brood" finds "vloerbrood", "kaas" finds "kaasplakken". */
export const wordsMatch = (query: string[], title: string[]): boolean =>
  query.length > 0 && query.every((q) => title.some((t) => t === q || (q.length >= 4 && (t.startsWith(q) || t.endsWith(q)))));

/** The seconds in a Retry-After header as milliseconds, or undefined. */
export const retryAfterMs = (r: Response): number | undefined => {
  const s = parseFloat(r.headers.get('retry-after') ?? '');
  return Number.isFinite(s) ? s * 1000 : undefined;
};

/** A store's reply status as the neutral price errors: 429 is rate limited, anything but 2xx is `HTTP n` (403 is Akamai on Jumbo). */
export function checkStatus(status: number, r?: Response): void {
  if (status === 429) throw new PriceRateLimited(r && retryAfterMs(r));
  if (status < 200 || status >= 300) throw new PriceSourceUnavailable(`HTTP ${status}`);
}

/** fetch + status + parse in the one shape every HTTP adapter uses; throws only PriceSourceUnavailable / PriceRateLimited.
 * With `unauthorized`, a 401 comes back as 'unauthorized' for the caller (an expired token) instead of an error. */
export async function getJson<T>(f: typeof fetch, url: string, init: RequestInit, schema: ZodType<T>): Promise<T>;
export async function getJson<T>(f: typeof fetch, url: string, init: RequestInit, schema: ZodType<T>, opts: { unauthorized: true }): Promise<T | 'unauthorized'>;
export async function getJson<T>(f: typeof fetch, url: string, init: RequestInit, schema: ZodType<T>, opts?: { unauthorized: true }): Promise<T | 'unauthorized'> {
  let r: Response;
  try { r = await f(url, init); } catch { throw new PriceSourceUnavailable('network'); }
  if (r.status === 401 && opts?.unauthorized) return 'unauthorized';
  checkStatus(r.status, r);
  try { return schema.parse(await r.json()); } catch { throw new PriceSourceUnavailable('unexpected reply'); }
}

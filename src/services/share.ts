// Phase 6b Task 3 (phone spec §15.1): text shared into Kompas from a shop app or the browser ("Nike Air Max 90
// € 129,95 https://…") becomes a prefilled pre-purchase check. Pure; the platform side is src/platform/share.ts.
//
// Only a number beside €, EUR or يورو is a price. Shop pages write it the Dutch or the English way, so the number
// itself is read by the amount fields' parser (src/lib/parseAmount.ts). One mark with exactly three digits after it
// ("1.299", "1,299") groups thousands, whichever mark it is: a shop price has no three decimals. A leading 0
// ("0.999") shows otherwise. A wrong amount gives a wrong "Can I afford it?", so in doubt there is none.
import { parseAmount } from '@/lib/parseAmount';

const LINK = /https?:\/\/\S+/gi;
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const MARK = /€|(?<!\p{L})eur(?!\p{L})|يورو/giu;
const D = '[0-9٠-٩۰-۹]';
// "1 299,00" (spaces group thousands; not out of "S24 899"), else digits with any marks between them.
const NUMBER = new RegExp(`(?:(?<![\\p{L}\\p{N}])|(?<=eur))${D}{1,3}(?:[ \\u00a0\\u2009\\u202f]${D}{3}(?!${D}))+(?:[.,٫]${D}{1,2}(?!${D}))?|${D}+(?:[.,٫٬]${D}+)*`, 'giu');

interface Span { start: number; end: number }
interface Num extends Span { raw: string; price: boolean } // price: written with a mark, so not a bare count or model number

/** The amount beside each currency mark; null when there is none, there are two different ones or one is in doubt. */
function readPrice(text: string): { cents: number; spans: Span[] } | null {
  const marks: Span[] = [...text.matchAll(MARK)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }));
  const markAt = (i: number) => marks.some((m) => m.start === i + (/^\s*/.exec(text.slice(i))?.[0].length ?? 0));
  const nums: Num[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const start = m.index!, end = start + m[0].length, after = text.slice(end);
    // Part of a word ("S24", "XM5", "2x") or a percentage: not an amount.
    if (/\p{L}$/u.test(text.slice(0, start)) && !marks.some((k) => k.end === start)) continue;
    if (/^\p{L}/u.test(after) && !marks.some((k) => k.start === end)) continue;
    if (/^\s?[%٪]/.test(after)) continue;
    nums.push({ start, end, raw: m[0], price: /[.,٫٬]/.test(m[0]) });
  }

  const found: { num: Num; mark: Span }[] = [];
  for (const mark of marks) {
    const before = nums.find((n) => n.end <= mark.start && /^\s{0,2}$/.test(text.slice(n.end, mark.start)));
    const after = nums.find((n) => n.start >= mark.end && /^\s{0,2}$/.test(text.slice(mark.end, n.start)));
    let take = before ? [before] : [];
    if (after) {
      if (!before || (after.price && !before.price)) take = [after];
      else if (after.price) take = [before, after];
      else if (!before.price) {
        // Two bare numbers around one sign ("Air Max 90 € 129"): the one after it, unless a word follows that one
        // ("1299 € 2 jaar"). Another sign after it makes both of them prices ("99 € 79 €").
        if (markAt(after.end)) take = [before, after];
        else if (/^\s*[\p{L}\p{N}]/u.test(text.slice(after.end))) return null;
        else take = [after];
      }
    }
    for (const num of take) {
      // "Xbox Series 2 499,00 €": a plain space before a trailing sign may group thousands or follow a model number.
      if (num === before && num.raw.includes(' ') && !/(^|[^\p{L}\p{N}\s])\s*$/u.test(text.slice(0, num.start))) return null;
      found.push({ num, mark });
    }
  }

  const values = new Set<number>();
  for (const { num, mark } of found) {
    // "2x € 4,99": the price of one; what they cost together is not written.
    if (/(?<![\p{L}\p{N}])([2-9]|[1-9]\d+)\s*[x×]\s*$/u.test(text.slice(0, Math.min(mark.start, num.start)))) return null;
    // A second price without its own sign ("€99.95 79.95"), or a range ("€ 10-20").
    for (const other of nums) {
      if (other === num || found.some((f) => f.num === other)) continue;
      const gap = other.start >= num.end ? text.slice(num.end, other.start) : text.slice(other.end, num.start);
      if (other.price && /^[\s/|→>–—-]*$/.test(gap)) return null;
      if (other.start >= num.end && /^[-–—]$/.test(gap)) return null;
    }
    const thousands = num.raw.includes('.') && !num.raw.includes(',') ? 'nl' : 'en'; // the language that groups with this mark
    const cents = /^[0٠۰][.,]\d{3}$/.test(num.raw) ? null : parseAmount(num.raw, thousands);
    if (!cents) return null;
    values.add(cents);
  }
  if (values.size !== 1) return null;
  const spans = found.map(({ num, mark }) => ({ start: Math.min(num.start, mark.start), end: Math.max(num.end, mark.end) }));
  return { cents: [...values][0], spans };
}

export function parseSharedText(text: string): { amountCents: number | null; label: string | null; url: string | null } {
  const url = text.match(LINK)?.[0] ?? null;
  // A link's numbers are no prices; "129,-" is 129.
  const plain = text.replace(LINK, '\n').replace(BIDI, '').replace(/(\d)[.,][-–—]{1,2}(?!\d)/g, '$1');
  const price = readPrice(plain);
  let rest = plain;
  for (const s of [...(price?.spans ?? [])].sort((a, b) => b.start - a.start)) rest = rest.slice(0, s.start) + ' ' + rest.slice(s.end);
  const label = rest.replace(/\s+/g, ' ').trim().slice(0, 60) || null;
  return { amountCents: price?.cents ?? null, label, url };
}

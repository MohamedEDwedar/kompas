// What the owner types in an amount field → cents (English first, Task 5). Every field reads every convention, whatever
// the app language: a decimal point or a decimal comma ("12.50", "12,50"), thousands grouped either way ("1,284.50",
// "1.284,50", spaces too), Arabic-Indic or Persian digits with Arabic's own marks ("١٬٢٨٤٫٥٠"), a leading sign, and the
// currency or bidi marks a pasted amount brings along ("€ 12,50", "١٢٫٥٠ يورو").
//
// The marks are read in this order:
// 1. ٫ (U+066B) is always the decimal mark and ٬ (U+066C) always a thousands mark.
// 2. Both '.' and ',' present: the last one is the decimal mark, the other groups thousands.
// 3. One of them, more than once: it groups thousands ("1.234.567").
// 4. One of them, once, followed by anything but exactly three digits: the decimal mark ("12,5", "12.50", "12,").
// 5. One of them, once, followed by exactly three digits ("1.284", "1,284"): ambiguous, so the app language decides. The
//    mark the language groups with is a thousands mark (English and Arabic ',' → 1,284 = €1,284.00; Dutch '.'), the
//    mark it writes decimals with is a decimal mark — and an amount has at most two decimals, so that reading is not an
//    amount (null) and the field waits for a correction rather than guess. Arabic writes ٫ and ٬; with Latin marks it
//    reads '.' as the decimal, as English does.
// Thousands groups are checked (1–3 digits, then threes); more than two decimals, letters or a broken group give null.
// Pure: no app imports but the notation table.
import type { Lang } from '@/state/session';
import { RULES } from './format';

const NOISE = /[\s   ‎‏؜‪-‮⁦-⁩]|€|يورو|eur/gi;
const LATIN_MARKS = ['.', ','] as const;

function latinDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

// The Latin mark a language writes decimals with: its own when Latin, else '.' (Arabic's ٫ has the point as its Latin twin).
function latinDecimal(lang: Lang): string {
  const d = RULES[lang].decimal;
  return (LATIN_MARKS as readonly string[]).includes(d) ? d : '.';
}

function decimalMark(s: string, lang: Lang): string | null {
  if (s.includes('٫')) return '٫';
  const dot = s.lastIndexOf('.');
  const comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) return dot > comma ? '.' : ',';
  const mark = dot >= 0 ? '.' : comma >= 0 ? ',' : null;
  if (!mark) return null;
  const parts = s.split(mark);
  if (parts.length > 2) return null;
  if (parts[1].length !== 3) return mark;
  return mark === latinDecimal(lang) ? mark : null;
}

export function parseAmount(text: string, lang: Lang): number | null {
  let s = latinDigits(text).replace(NOISE, '');
  let sign = 1;
  if (/^[-−]/.test(s)) { sign = -1; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  if (!/^[0-9.,٫٬]*[0-9][0-9.,٫٬]*$/.test(s)) return null;
  const dec = decimalMark(s, lang);
  const at = dec ? s.lastIndexOf(dec) : -1;
  const int = at >= 0 ? s.slice(0, at) : s;
  const frac = at >= 0 ? s.slice(at + 1) : '';
  if (!/^\d{0,2}$/.test(frac)) return null;
  const groups = int.split(/[.,٬]/);
  const marks = new Set(int.replace(/\d/g, ''));
  if (marks.size > 1 || (dec && marks.has(dec))) return null;
  if (groups.length > 1 && !(/^\d{1,3}$/.test(groups[0]) && groups.slice(1).every((g) => /^\d{3}$/.test(g)))) return null;
  const whole = groups.join('');
  if (!/^\d*$/.test(whole) || (whole === '' && frac === '')) return null;
  const cents = Number(whole || '0') * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return null;
  return cents === 0 ? 0 : sign * cents;
}

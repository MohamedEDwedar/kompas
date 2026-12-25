import { ibanRegex } from '@/lib/iban';
import { EMAIL, PHONE_INTL, PHONE_NL, POSTCODE } from '@/lib/pii';
import type { Target, TextKind } from './types';

// First version, as the appendix of the amendments has it: the attack table in __tests__/mask.test.ts shows what it lets through.
export const PLACEHOLDER = /⟦(\d+)⟧/g;
const FSI = '\u2068';
const PDI = '\u2069';
const DIG = '0-9\\u0660-\\u0669\\u06F0-\\u06F9';
const HOLD = '\\uE000-\\uF8FF';
const UP = 'A-ZÀ-ÖØ-Þ';
const LET = 'A-Za-zÀ-ÖØ-öø-ÿ';
const PART = "(?:van|von|de|den|der|het|ter|ten|te|el|al|ben|bin|'t)";
const NAME = `(?:${PART}\\s+)*[${UP}][${LET}'-]+(?:\\s+(?:${PART}\\s+)*[${UP}][${LET}'-]+)*`;
const TITLES = ['dhr', 'mevr', 'mevrouw', 'meneer', 'heer', 'mw', 'hr', 'fam', 'familie', 'dr', 'drs', 'ir', 'ing', 'juf', 'juffrouw', 'meester', 'tante', 'oom', 'opa', 'oma'];
const TITLED = new RegExp(`(^|[^${LET}])((?:${TITLES.flatMap((t) => [t, t[0].toUpperCase() + t.slice(1)]).join('|')})\\.?\\s+)(${NAME})`, 'g');
const INITIALS = new RegExp(`(^|[^${LET}])((?:[${UP}]\\.\\s?){1,5}${NAME})`, 'g');
const CAPITAL = new RegExp(`([${LET}${HOLD},;:)]\\s+|[-–—/]\\s*|["'(])(?=(?:${PART}\\s+)*[${UP}][${LET}'-]*[a-zà-öø-ÿ])(${NAME})`, 'g');
const CALENDAR = /^(?:van |in |of )?(?:jan(?:uar[iy])?|feb(?:ruar[iy])?|maart|march|mrt|mar|apr(?:il)?|mei|may|jun[ie]?|jul[iy]?|aug(?:ustus|ust)?|sept?(?:ember)?|okt(?:ober)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;
const DIGIT_WORD = new RegExp(`[^\\s${HOLD}]*[${DIG}][^\\s${HOLD}]*`, 'g');
const QUANTITY = new RegExp(`^\\(?(?:x?[${DIG}]{1,3}|[${DIG}]{1,4}(?:[.,][${DIG}]{1,2})?-?(?:x|st|stuks|g|gr|gram|kg|mg|ml|cl|dl|l|liter|cm|mm|m|w|v|gb|tb|inch|pack|%))\\)?[.,;]?$`, 'i');
const CREDITOR = /\b[A-Z]{2}\d{2}ZZZ[A-Z0-9]+/gi;
const LINK = /(?:https?:\/\/|www\.)\S+/gi;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function prepare(kind: TextKind, raw: string, known: readonly string[] = []): { source: string; tokens: string[]; sendable: boolean } {
  const held: string[] = [];
  const hold = (v: string) => { held.push(v); return String.fromCharCode(0xe000 + held.length - 1); };
  let s = raw.replace(/[⟦⟧\uE000-\uF8FF\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000);
  for (const re of [EMAIL, LINK, ibanRegex(), CREDITOR, PHONE_INTL, PHONE_NL, POSTCODE]) s = s.replace(re, (m) => hold(m));
  const names = [...new Set(known.map((n) => n.trim()).filter((n) => n.length >= 2))].sort((a, b) => b.length - a.length);
  for (const n of names) s = s.replace(new RegExp(`(^|[^${LET}])(${escapeRe(n)})(?![${LET}])`, 'gi'), (_m, before: string, v: string) => before + hold(v));
  const line = kind === 'order_line' || kind === 'receipt_line';
  if (!line) {
    s = s.replace(TITLED, (_m, before: string, title: string, v: string) => before + title + hold(v));
    s = s.replace(INITIALS, (_m, before: string, v: string) => before + hold(v));
    s = s.replace(CAPITAL, (m, before: string, v: string) => (CALENDAR.test(v) ? m : before + hold(v)));
  }
  s = s.replace(DIGIT_WORD, (w) => {
    if (line && QUANTITY.test(w)) return w;
    const end = /[.,;:)]*$/.exec(w)![0];
    return hold(w.slice(0, w.length - end.length)) + end;
  });
  const words = s.replace(/[\uE000-\uF8FF]/g, ' ');
  const tokens: string[] = [];
  const source = s.replace(/[\uE000-\uF8FF]/g, (c) => { tokens.push(held[c.charCodeAt(0) - 0xe000]); return `⟦${tokens.length}⟧`; });
  return { source, tokens, sendable: source.length <= 500 && /[A-Za-zÀ-ÿ\u0600-\u06FF]{3,}/.test(words) };
}

export const leaks = (_source: string, _known: readonly string[] = [], _kind?: TextKind): boolean => false;
export const placeholders = (s: string): string[] => [...s.matchAll(PLACEHOLDER)].map((m) => m[0]);
export const decodeEntities = (s: string): string => s;
export const toWire = (source: string): string => source;
export const settle = (out: string, _source: string): string | null => out;
export const fromWire = (out: string, source: string): string | null => settle(decodeEntities(out), source);
export const restore = (text: string, tokens: string[], target: Target): string =>
  text.replace(PLACEHOLDER, (_m, n: string) => { const v = tokens[Number(n) - 1]; return v === undefined ? '' : target === 'ar' ? `${FSI}${v}${PDI}` : v; });
export const remask = (edited: string, _tokens: string[]): string => edited;

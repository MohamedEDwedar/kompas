import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import everyday from '../../../config/everydayWords.json';

// K-1, K-8 (known problems, part three): the names of people do not go to the owner's model, and the owner still reads them. What is sent holds a code, "[p-1]", in place
// of each name; what comes back is turned back before a tool runs, before the owner is asked and before the answer is kept and shown. One set of codes serves one question
// with all that goes along with it, so a name has one code in all of it; the next question, for which everything is sent again, makes its own. Pure.

/**
 * The name of a payment that may be a person's (K-17: all of it, also when it is a surname only). A tool marks it so, because only the tool knows the payment; as JSON it is
 * withheld, so a result that nobody put codes in names no one either.
 */
export class PersonName {
  constructor(readonly name: string) {}
  toJSON(): string { return NAME_WITHHELD; }
}

export interface KnownNames {
  /** Everybody whose name stays on the phone, as it is written anywhere. */
  people: readonly string[];
  /** Companies and shops: a first name inside one of these is no person's. */
  companies: readonly string[];
  /** Words that name nobody, whoever is called so ("Huur"). */
  words: readonly string[];
  /** Names that a tool gave earlier today: who was renamed since then is on no other list, and the old name can still stand in an answer. A company's stays one. */
  earlier?: readonly string[];
}
export interface Codes {
  /** Codes for the names in a text. `own`: the owner's own question, where a first name counts in small letters too (K-16). */
  hide(text: string, own?: boolean): string;
  /** The same for a tool's result. */
  hideIn(value: unknown): unknown;
  /** The names for the codes in an answer. A code that was never given out is left out. */
  show(text: string): string;
  /** The names for the codes in a tool's arguments; `unknown`: the codes that were never given out. */
  showIn(value: unknown): { value: unknown; unknown: string[] };
}

const LETTERS = '\\p{L}\\p{M}\\p{N}';
const HYPHEN = '[-‐‑‒–—−_]';
const DIGIT = '[0-9٠-٩۰-۹]';
// "[p-1]" and what a model makes of it: "[P 1]", "\[p-1\]", "p-1", Arabic digits. Without brackets it is no part of a word ("op-1"), but an Arabic prefix joins on ("لp-1").
const GIVEN = `\\\\*\\[\\s*p\\s*${HYPHEN}?\\s*(${DIGIT}+)\\s*\\\\*\\]|(?<![A-Za-z\u00c0-\u024f\u0300-\u036f\\p{N}])\\[?p${HYPHEN}(${DIGIT}+)\\]?(?![${LETTERS}])`;
// What it changed into something else: "[Person 1]", "[persoon-2]", "[x-1]". Never a code that was given out.
const CHANGED = `\\\\*\\[\\s*(?:(?:person|persoon|people|payee|name|naam|code|شخص|اسم)\\s*${HYPHEN}?|\\p{L}{1,10}${HYPHEN})\\s*${DIGIT}+\\s*\\\\*\\]`;
const codeLike = () => new RegExp(`${GIVEN}|${CHANGED}`, 'giu');
const numberOf = (s: string) => Number([...s].map((d) => { const c = d.charCodeAt(0); return c >= 0x6f0 ? c - 0x6f0 : c >= 0x660 ? c - 0x660 : d; }).join(''));

const PLAIN: Record<string, string> = { ı: 'i', ø: 'o', ł: 'l', đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe' };
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[ıøłđßæœ]/g, (c) => PLAIN[c]);
interface Word { fold: string; raw: string; at: number; end: number }
const wordsOf = (text: string): Word[] => [...text.matchAll(new RegExp(`[${LETTERS}]+`, 'gu'))].map((m) => ({ fold: fold(m[0]), raw: m[0], at: m.index!, end: m.index! + m[0].length }));
/** One code per name, in capitals or not. Another spelling ("L. Anker") is another name: a label has to come back as it is written. */
const sameName = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim();
const keyOf = (name: string) => wordsOf(name).map((w) => w.fold).join(' ');
/**
 * The names the model means by a word, among those of the rows it can get: it reads codes, so it cannot leave out the ones it did not mean (K-22). Names that hold it as a
 * word of their own, accents and capitals aside ("jan": "Jan de Boer"); only without any, those with it inside another word ("L. Jansen"), and that is `loose`.
 */
export function namesWith(names: readonly string[], asked: string): { names: string[]; loose: boolean } {
  const word = keyOf(asked);
  const own = names.filter((n) => ` ${keyOf(n)} `.includes(` ${word} `));
  const found = own.length || !word ? own : names.filter((n) => keyOf(n).includes(word));
  return { names: found, loose: found !== own && found.length > 0 };
}
/** What may stand between two words of one name: "J. de Vries", "Smit-de Wit", "H & M". */
const JOINS = /^[\s.'’&/-]{1,4}$/;
const isUpper = (w: string) => { const c = [...w][0]; return c !== c.toLowerCase(); };
// A capital, or a script that has none.
const isCapital = (w: string) => { const c = [...w][0]; return isUpper(w) || c.toLowerCase() === c.toUpperCase(); };
/** `w` is the word `x`, or that with the s that Dutch puts behind a name ("Annes verjaardag"): where it ends in the text, without that s. */
const endOf = (w: Word | undefined, x: string): number | null => (w?.fold === x ? w.end : x.length > 2 && w?.fold === `${x}s` ? w.end - 1 : null);

const folded = (lists: string[][]) => new Set(lists.flat().map(fold));
const LANGS = [everyday.nl, everyday.en, everyday.ar];
const MONTHS = folded(LANGS.map((l) => l.months));
const TIME = folded(LANGS.map((l) => l.time)); // "voor" and "from" are not in it: those stand before a person as well
const EVERYDAY = new Set([...MONTHS, ...folded(LANGS.map((l) => l.words))]);
/** Whether the words around a month say that it is one: "in Jan", "5 May", "May 2026". Not "1. Jan: € 45", nor a name beside a whole date or an amount (N-2). */
function isDate(words: Word[], i: number, text: string): boolean {
  const before = words[i - 1], after = words[i + 1];
  const number = (w: Word) => (/^\p{N}{1,4}$/u.test(w.raw) ? numberOf(w.raw) : 0);
  const day = (w: Word) => number(w) >= 1 && number(w) <= 31 && !/(?:\p{N}[-‐‑–/.,:]|€\s?)$/u.test(text.slice(Math.max(0, w.at - 2), w.at));
  const year = (w: Word) => number(w) >= 1900 && number(w) < 2100 && !/^(?:[-‐‑–/]|\.\p{N})/u.test(text.slice(w.end, w.end + 2));
  return (!!before && /^[^\S\r\n]{1,3}$/.test(text.slice(before.end, words[i].at)) && (TIME.has(before.fold) || day(before)))
    || (!!after && /^(?:[.,]|[^\S\r\n]){1,3}$/.test(text.slice(words[i].end, after.at)) && year(after));
}

// First words that are no first name: titles, particles, articles, and what a body calls itself.
const NO_FIRST_NAME = new Set(['en', 'of', 'hr', 'mw', 'mr', 'ms', 'dr', 'ir', 'jr', 'de', 'la', 'le', 'du', 'da', 'di', 'el', 'al', 'in', 'op', 'te', 'st', 'heer', 'dhr', 'mevrouw', 'mevr', 'mrs', 'mej', 'familie', 'fam', 'erven', 'van', 'von', 'der', 'den', 'des', 'ten', 'ter', 'het', 'een', 'the', 'and', 'abu', 'bin', 'ibn',
  'stichting', 'vereniging', 'gemeente', 'provincie', 'waterschap', 'maatschap', 'praktijk', 'bakkerij', 'restaurant', 'garage', 'kapsalon', 'school', 'hotel']);
/** The first name of a name that reads as a person's: letters only, two to five words, and no initial. */
function firstNameOf(name: Word[]): string | null {
  const [first] = name;
  return name.length >= 2 && name.length <= 5 && first.fold.length >= 2 && !NO_FIRST_NAME.has(first.fold) && name.every((w) => !/\p{N}/u.test(w.raw)) ? first.fold : null;
}

/** A tool's fields that hold one name of a payment or a shop: such a name is a person's as a whole, or nobody's. */
export const NAME_FIELDS = new Set(['merchant', 'store', 'suggestions']);
/** Fields that hold the name of a fixed cost or a debt: Kompas calls one that it found as its payee. */
const LABEL_FIELDS = new Set(['label', 'amounts_not_known']);
/** Fields that are keys of the app, and are read back as they are. */
const KEYS = new Set(['category', 'link']);

export function codesFor(names: KnownNames): Codes {
  const nobody = new Set(names.words.flatMap((w) => wordsOf(w).map((x) => x.fold)));
  const persons = new Set<string>(); // whole names
  const alone = new Set<string>(); // names of one word, and first names
  const byFirst = new Map<string, { words: string[]; person: boolean }[]>();
  const known = (words: string[], person: boolean) => {
    const list = byFirst.get(words[0]);
    if (list) list.push({ words, person });
    else byFirst.set(words[0], [{ words, person }]);
  };
  const companyWords = (name: string): string[] => {
    const words = wordsOf(name).map((w) => w.fold);
    while (words.length && /^\p{N}+$/u.test(words[words.length - 1])) words.pop(); // "Albert Heijn 1427"
    return words;
  };
  const companies = new Set(names.companies.map((n) => companyWords(n).join(' ')));
  const written = new Map<string, string>(); // how the app writes a whole name
  const earlier = (names.earlier ?? []).filter((n) => !companies.has(companyWords(n).join(' ')));
  // A payee whose whole name is one word may be written in small letters ("mama"), and an answer has it as it is written (N-1).
  const met = new Set(earlier.map(keyOf).filter((n) => !n.includes(' ')));
  for (const name of [...names.people, ...earlier]) {
    const words = wordsOf(name);
    if (!words.length) continue;
    if (words.length > 1 && !written.has(sameName(name))) written.set(sameName(name), name);
    persons.add(words.map((w) => w.fold).join(' '));
    const single = words.length === 1 ? words[0].fold : firstNameOf(words);
    if (single && !nobody.has(single)) alone.add(single);
    if (words.length > 1) known(words.map((w) => w.fold), true);
  }
  for (const name of companies) if (name.includes(' ') && !persons.has(name)) known(name.split(' '), false);
  for (const list of byFirst.values()) list.sort((a, b) => b.words.length - a.words.length || Number(b.person) - Number(a.person));

  const numbers = new Map<string, number>();
  const given: string[] = []; // by number, from 1
  // Turned back, a whole name is written as the app writes it, and a first name as it stood where it was met first: the word the owner wrote (K-16).
  const code = (name: string): string => {
    const key = sameName(name);
    let n = numbers.get(key);
    if (n === undefined) { n = given.push(written.get(key) ?? name); numbers.set(key, n); }
    return `[p-${n}]`;
  };

  /** `start`: `text` is where the owner's question begins. */
  const hideNames = (text: string, own: boolean, start: boolean): string => {
    const words = wordsOf(text);
    let out = '', from = 0;
    // Whether the word at `i`, up to `end`, stands there as a name. A word that has a code already was a name before, so it is one in small letters too: the answer has a
    // first name as the owner typed it, and goes out again with the next question (C-1). An everyday word is stricter (K-23); in Arabic, which has no capitals, it is the
    // name of a payee that a tool gave, but not in the owner's question (K-27).
    const isName = (i: number, end: number): boolean => {
      const w = words[i], raw = text.slice(w.at, end);
      if (!EVERYDAY.has(fold(raw))) return own || isCapital(raw) || numbers.has(sameName(raw)) || met.has(fold(raw));
      return (isUpper(raw) || (!own && isCapital(raw) && met.has(fold(raw)))) && !(start && i === 0 && end === w.end) && !(MONTHS.has(fold(raw)) && isDate(words, i, text));
    };
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const stands = (name: string[], exact: boolean) => name.every((x, n) => (n === name.length - 1 && !exact ? endOf(words[i + n], x) !== null : words[i + n]?.fold === x)
        && (n === 0 || JOINS.test(text.slice(words[i + n - 1].end, words[i + n].at))));
      const longest = byFirst.get(w.fold)?.find((e) => stands(e.words, false));
      const hit = longest && (byFirst.get(w.fold)!.find((e) => e.words.length === longest.words.length && stands(e.words, true)) ?? longest); // "J. Smits" before "J. Smit" with an s (N-3)
      const single = alone.has(w.fold) ? w.fold : w.fold.slice(0, -1);
      const end = hit ? endOf(words[i + hit.words.length - 1], hit.words[hit.words.length - 1]) : alone.has(single) ? endOf(w, single) : null;
      // Not "Lisa" of "Lisa-Marie": a whole word.
      const whole = !/[\p{L}\p{N}][-‐‑]$/u.test(text.slice(0, w.at)) && !/^[-‐‑]\p{L}/u.test(text.slice(w.end, w.end + 2));
      if (end !== null && (hit ? hit.person : whole && isName(i, end))) {
        out += text.slice(from, w.at) + code(text.slice(w.at, end));
        from = end;
      }
      if (hit) i += hit.words.length - 1;
    }
    return out + text.slice(from);
  };
  const hide = (text: string, own = false): string => {
    let out = '', from = 0;
    for (const m of text.matchAll(codeLike())) { // text that looks like a code gets one of its own, so that it comes back as it was
      out += hideNames(text.slice(from, m.index), own, own && from === 0) + code(m[0]);
      from = m.index! + m[0].length;
    }
    return out + hideNames(text.slice(from), own, own && from === 0);
  };
  const hideIn = (value: unknown, field = ''): unknown => {
    if (value instanceof PersonName) return code(value.name);
    // A fixed cost that Kompas found is called as its payee, "mama" too. "Huur" is the word of a category (K-28).
    if (LABEL_FIELDS.has(field) && typeof value === 'string' && persons.has(keyOf(value)) && !nobody.has(keyOf(value))) return code(value);
    // The name of a shop stays as it is; only what reads as a code in it ("Parkeergarage P-1") gets one of its own, or it would come back as somebody's name.
    if (typeof value === 'string') return KEYS.has(field) ? value : !NAME_FIELDS.has(field) ? hide(value) : persons.has(keyOf(value)) ? code(value) : value.replace(codeLike(), (found) => code(found));
    if (Array.isArray(value)) return value.map((v) => hideIn(v, field));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hideIn(v, k)]));
    return value;
  };

  const back = (text: string, unknown: string[]): string => text.replace(codeLike(), (found: string, a?: string, b?: string) => {
    const name = a ?? b ? given[numberOf((a ?? b)!) - 1] : undefined;
    if (name === undefined) unknown.push(found);
    return name ?? '';
  });
  const show = (text: string): string => {
    const unknown: string[] = [];
    const out = back(text, unknown);
    // What a code left out leaves behind: a space before a comma, two commas, two spaces.
    return unknown.length ? out.replace(/[ \t]+([,.;:!?،؛])/g, '$1').replace(/([,;:،؛])(?:[ \t]*[,;:،؛])+/g, '$1').replace(/[ \t]{2,}/g, ' ').trim() : out;
  };
  const showIn = (value: unknown): { value: unknown; unknown: string[] } => {
    const unknown: string[] = [];
    const walk = (v: unknown): unknown => (typeof v === 'string' ? back(v, unknown) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v);
    return { value: walk(value), unknown };
  };
  return { hide, hideIn, show, showIn };
}

import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';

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
// "[p-1]" and what a model makes of it: "[P 1]", "p-1", Arabic digits.
const GIVEN = `\\[\\s*p\\s*${HYPHEN}?\\s*(${DIGIT}+)\\s*\\]|(?<![${LETTERS}])\\[?p${HYPHEN}(${DIGIT}+)\\]?(?![${LETTERS}])`;
// What it changed into something else: "[Person 1]", "[persoon-2]", "[x-1]". Never a code that was given out.
const CHANGED = `\\[\\s*(?:(?:person|persoon|people|payee|name|naam|code|شخص|اسم)\\s*${HYPHEN}?|\\p{L}{1,10}${HYPHEN})\\s*${DIGIT}+\\s*\\]`;
const codeLike = () => new RegExp(`${GIVEN}|${CHANGED}`, 'giu');
const numberOf = (s: string) => Number([...s].map((d) => { const c = d.charCodeAt(0); return c >= 0x6f0 ? c - 0x6f0 : c >= 0x660 ? c - 0x660 : d; }).join(''));

const PLAIN: Record<string, string> = { ı: 'i', ø: 'o', ł: 'l', đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe' };
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[ıøłđßæœ]/g, (c) => PLAIN[c]);
interface Word { fold: string; raw: string; at: number; end: number }
const wordsOf = (text: string): Word[] => [...text.matchAll(new RegExp(`[${LETTERS}]+`, 'gu'))].map((m) => ({ fold: fold(m[0]), raw: m[0], at: m.index!, end: m.index! + m[0].length }));
/** One code per name, in capitals or not. Another spelling ("L. Anker") is another name: a label has to come back as it is written. */
const sameName = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim();
const keyOf = (name: string) => wordsOf(name).map((w) => w.fold).join(' ');
/** What may stand between two words of one name: "J. de Vries", "Smit-de Wit", "H & M". */
const JOINS = /^[\s.'’&/-]{1,4}$/;
// A capital, or a script that has none.
const isCapital = (w: string) => { const c = [...w][0]; return c !== c.toLowerCase() || c.toLowerCase() === c.toUpperCase(); };

// First words that are no first name: titles, particles, articles, and what a body calls itself.
const NO_FIRST_NAME = new Set(['hr', 'mw', 'mr', 'ms', 'dr', 'ir', 'jr', 'de', 'la', 'le', 'du', 'da', 'di', 'el', 'al', 'in', 'op', 'te', 'st', 'heer', 'dhr', 'mevrouw', 'mevr', 'mrs', 'mej', 'familie', 'fam', 'erven', 'van', 'von', 'der', 'den', 'des', 'ten', 'ter', 'het', 'een', 'the', 'and', 'abu', 'bin', 'ibn',
  'stichting', 'vereniging', 'gemeente', 'provincie', 'waterschap', 'maatschap', 'praktijk', 'bakkerij', 'restaurant', 'garage', 'kapsalon', 'school', 'hotel']);
/** The first name of a name that reads as a person's: letters only, two to five words, and no initial. */
function firstNameOf(name: Word[]): string | null {
  const [first] = name;
  return name.length >= 2 && name.length <= 5 && first.fold.length >= 2 && !NO_FIRST_NAME.has(first.fold) && name.every((w) => !/\p{N}/u.test(w.raw)) ? first.fold : null;
}

/** A tool's fields that hold one name of a payment or a shop: such a name is a person's as a whole, or nobody's. */
const NAME_FIELDS = new Set(['merchant', 'store', 'suggestions']);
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
  const written = new Map<string, string>(); // how the app writes a whole name
  for (const name of names.people) {
    const words = wordsOf(name);
    if (!words.length) continue;
    if (words.length > 1 && !written.has(sameName(name))) written.set(sameName(name), name);
    persons.add(words.map((w) => w.fold).join(' '));
    const single = words.length === 1 ? words[0].fold : firstNameOf(words);
    if (single && !nobody.has(single)) alone.add(single);
    if (words.length > 1) known(words.map((w) => w.fold), true);
  }
  for (const name of names.companies) {
    const words = wordsOf(name).map((w) => w.fold);
    while (words.length && /^\p{N}+$/u.test(words[words.length - 1])) words.pop(); // "Albert Heijn 1427"
    if (words.length > 1 && !persons.has(words.join(' '))) known(words, false);
  }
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

  const hideNames = (text: string, own: boolean): string => {
    const words = wordsOf(text);
    let out = '', from = 0;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const hit = byFirst.get(w.fold)?.find((e) => e.words.every((x, n) => words[i + n]?.fold === x && (n === 0 || JOINS.test(text.slice(words[i + n - 1].end, words[i + n].at)))));
      const last = hit ? words[i + hit.words.length - 1] : w;
      // Not "Lisa" of "Lisa-Marie": a whole word.
      const whole = !/[\p{L}\p{N}][-‐‑]$/u.test(text.slice(0, w.at)) && !/^[-‐‑]\p{L}/u.test(text.slice(w.end));
      if (hit ? hit.person : alone.has(w.fold) && whole && (own || isCapital(w.raw))) {
        out += text.slice(from, w.at) + code(text.slice(w.at, last.end));
        from = last.end;
      }
      if (hit) i += hit.words.length - 1;
    }
    return out + text.slice(from);
  };
  const hide = (text: string, own = false): string => {
    let out = '', from = 0;
    for (const m of text.matchAll(codeLike())) { // text that looks like a code gets one of its own, so that it comes back as it was
      out += hideNames(text.slice(from, m.index), own) + code(m[0]);
      from = m.index! + m[0].length;
    }
    return out + hideNames(text.slice(from), own);
  };
  const hideIn = (value: unknown, field = ''): unknown => {
    if (value instanceof PersonName) return code(value.name);
    if (typeof value === 'string') return KEYS.has(field) ? value : !NAME_FIELDS.has(field) ? hide(value) : persons.has(keyOf(value)) ? code(value) : value;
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

// The text as the masking reads it: a folded copy with accents off, full-width and Arabic digits as 0-9, one kind of dash
// and quote. The copy has the same length as the text, so a place in it is the same place in the text. In it "|" stands
// for a value already kept back: a sign like any other, never part of a name. No lookbehind and no \p{…}: Hermes.

export type Span = [from: number, to: number];

// Soft hyphens, zero-width, direction and variation characters: nobody sees them, and one inside a number would hide it.
export const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/g;
export const tidy = (s: string) => s.replace(INVISIBLE, '').normalize('NFC').replace(/[\u0000-\u001F\u007F-\u009F⟦⟧]/g, ' ').replace(/\s+/g, ' ').trim();

const pairs = (from: string, to: string): [string, string][] => Array.from(from, (c) => [c, to]);
const SIGNS = new Map<string, string>([
  ...pairs('‘’‚‛ʼʹ′´‹›', "'"), ...pairs('“”„‟«»″', '"'), ...pairs('‐‑‒–—―−﹘﹣', '-'), ...pairs('…٬', '.'), ...pairs('،٫', ','), ...pairs('؛', ';'), ...pairs('؟', '?'), ...pairs('٪', '%'), ...pairs('×', 'x'),
  // Arabic letters people write in more than one way
  ...pairs('أإآٱ', 'ا'), ...pairs('ىی', 'ي'), ...pairs('ة', 'ه'), ...pairs('ک', 'ك'),
  // Latin letters that are no letter plus accent
  ...pairs('ßſ', 's'), ...pairs('æ', 'a'), ...pairs('Æ', 'A'), ...pairs('œø', 'o'), ...pairs('ŒØ', 'O'), ...pairs('đð', 'd'), ...pairs('ĐÐ', 'D'), ...pairs('þ', 't'), ...pairs('Þ', 'T'), ...pairs('ł', 'l'), ...pairs('Ł', 'L'), ...pairs('ıĳ', 'i'), ...pairs('Ĳ', 'I'), ...pairs('ħ', 'h'), ...pairs('Ħ', 'H'),
]);
function foldChar(c: string): string {
  const known = SIGNS.get(c);
  if (known) return known;
  const code = c.charCodeAt(0);
  if (code >= 0xff01 && code <= 0xff5e) return String.fromCharCode(code - 0xfee0); // full width
  if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
  if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
  const latin = (code >= 0xc0 && code <= 0x24f && code !== 0xf7) || (code >= 0x1e00 && code <= 0x1eff);
  if (!latin) return c;
  const base = c.normalize('NFD')[0];
  return /[A-Za-z]/.test(base) ? base : c === c.toLowerCase() ? 'x' : 'X';
}
const folded = new Map<string, string>();
export const fold = (s: string) => s.replace(/[^\u0000-\u007F]/g, (c) => {
  let f = folded.get(c);
  if (f === undefined) folded.set(c, (f = foldChar(c)));
  return f;
});

/** The letters of Arabic, for a character class. */
export const AR = '\\u0621-\\u065F\\u0670-\\u06D3';
/** Vowel signs and the stretch mark, that may stand behind any Arabic letter. */
export const MARKS = '[\\u0640\\u064B-\\u065F\\u0670]*';
/** Arabic words (folded, split by a space) as one alternation. */
export const arabic = (words: string) => words.split(' ').map((w) => Array.from(w, (c) => c + MARKS).join('')).join('|');

export const WORD = new RegExp(`[A-Za-z${AR}]+(?:['&-][A-Za-z${AR}]+)*`, 'g');
/** In a pattern: no letter in front (START also catches the sign in front), none behind. */
export const START = '(^|[^A-Za-z])';
/** For words with hyphens in them: it does not start again at every hyphen. */
export const START_WORD = "(^|[^A-Za-z'-])";
export const END = '(?![A-Za-z])';
export const MONTH = 'jan(?:uari|uary)?|feb(?:ruari|ruary)?|maart|march|mrt|mar|apr(?:il)?|mei|may|jun[ei]?|jul[iy]?|aug(?:ustus|ust)?|sept?(?:ember)?|o[kc]t(?:ober)?|nov(?:ember)?|dec(?:ember)?';

/** A sticky pattern at one place of the text. */
export const here = (re: RegExp, t: string, at: number) => { re.lastIndex = at; return re.exec(t); };

/** In order, none touching another. */
export function union(spans: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const [from, to] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** `s`: the word without its accents, `low`: that in small letters, `own`: as it is written. */
export interface Word { s: string; low: string; own: string; from: number; to: number }
/** A letter with an accent, or one that is no letter of English. */
const ACCENT = /[\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u1E00-\u1EFF]/;
/** The words of a folded text. `plain`: the text itself, for the accents. */
export const wordsOf = (t: string, plain = t): Word[] => Array.from(t.matchAll(WORD), (m) => {
  const from = m.index;
  const own = ACCENT.test(plain.slice(from, from + m[0].length)) ? Array.from(m[0], (c, i) => (ACCENT.test(plain[from + i]) ? plain[from + i] : c)).join('') : m[0];
  return { s: m[0], low: m[0].toLowerCase(), own, from, to: from + m[0].length };
});
/** Whether a word has a letter Dutch does not use: a name, or a word no list has. */
export const foreign = (own: string): boolean => /[ÃÅÆÇÐÑÕØÝÞßãåæçðñõøýþÿ\u0100-\u0131\u0134-\u024F\u1E00-\u1EFF]/.test(own);

export interface Run {
  /** Whether word i is held back. */
  held: (i: number) => boolean;
  /** Whether word i belongs to a name when it stands in front of a held word or between two: "van", "de". */
  part: (i: number) => boolean;
  /** Whether nothing but a space stands between word i and the next, or what else keeps a name together. */
  joined: (i: number) => boolean;
  /** Whether word i, behind a held word, belongs to it: the "Le" of "Nguyen Le", the "E." of "Yildiz E.". */
  tail?: (i: number) => boolean;
}
/** Held words next to each other as one stretch, with the parts in front of them and between them. */
export function runs(words: readonly Word[], o: Run): Span[] {
  const spans: Span[] = [];
  for (let i = 0; i < words.length; i++) {
    if (!o.held(i)) continue;
    let a = i;
    while (a > 0 && !o.held(a - 1) && o.joined(a - 1) && o.part(a - 1)) a--;
    if (i - a === 1 && words[a].s === 'van') a = i; // "verjaardag van Lisa": "of", no part of the name
    let b = i;
    for (let k = i + 1; k < words.length && (o.joined(k - 1) || (b === k - 1 && o.tail?.(k))); k++) {
      if (o.held(k) || (b === k - 1 && o.tail?.(k))) b = k;
      else if (!o.part(k)) break;
    }
    spans.push([words[a].from, words[b].to]);
    i = b;
  }
  return union(spans);
}

import { END, START, union, WORD, type Span } from './text';
import { ABBREVIATIONS, ALSO_SURNAMES, inBankLists, JOINERS, PARTICLES, TITLES } from './words';

// The words of a bank text (rulings S-10, S-11 and S-13): only words of the lists are sent, in every case, and every other
// word is held back. Nobody has to know what a name looks like. A listed word that is a name as well ("Bank", "Zondag") is
// held when something says that it is one here: a title or a single letter in front of it, or, for the titles that are
// surnames too, a word next to it that is held.

/** "i.v.m.", "a.u.b.", "t/m": letters that are words. In capitals they may be initials, but for "T.N.V." and "T.A.V.". */
const SHORT = new RegExp(`${START}((?:[A-Za-z]\\.){1,5}[A-Za-z]?|[tp]\\/m)${END}`, 'gi');
const AS_TITLE = new Set(['tnv', 'tav']);

type Why = 'said' | 'touches' | 'unknown' | null;
interface Word { low: string; from: number; to: number; letter: boolean }

/**
 * What of a folded bank text is held back, word by word. `taken`: what other rules hold already (in order), names among it.
 * `unknown`: some word is held for no other reason than that no list has it, nor one next to it.
 */
export function bankSpans(t: string, taken: readonly Span[]): { spans: Span[]; unknown: boolean } {
  const words: Word[] = Array.from(t.matchAll(WORD), (m) => { const low = m[0].toLowerCase(); return { low, from: m.index, to: m.index + m[0].length, letter: /^[a-z]$/.test(low) }; });
  const last = words.length - 1;
  const gap = (i: number) => t.slice(words[i].to, words[i + 1].from); // between word i and the next

  const short = new Set<number>(); // where the letters of an abbreviation stand
  const titles = new Set<number>(); // and the last letter of "t.n.v."
  for (const m of t.matchAll(SHORT)) {
    const from = m.index + m[1].length;
    const letters = m[2].replace(/[^A-Za-z]/g, '').toLowerCase();
    const title = AS_TITLE.has(letters);
    if (!m[2].includes('/') && !(ABBREVIATIONS.has(letters) && (title || /[a-z]/.test(m[2])))) continue;
    for (let i = 0; i < m[2].length; i++) if (/[A-Za-z]/.test(m[2][i])) short.add(from + i);
    if (title) titles.add(from + m[2].replace(/\.$/, '').length - 1);
  }

  let n = 0;
  const why: Why[] = words.map((w) => {
    while (n < taken.length && taken[n][1] <= w.from) n++;
    if (n < taken.length && taken[n][0] < w.to) return 'said';
    return short.has(w.from) || inBankLists(w.low) ? null : 'unknown';
  });

  // Behind a title or a single letter the next word is a name, over "van" and "de", whatever list it is in.
  words.forEach((w, i) => {
    const letter = w.letter && !short.has(w.from);
    if (i === last || !(letter || titles.has(w.from) || TITLES.has(w.low)) || !(letter ? /^(?:[./] ?| )$/ : /^(?:[.:/] ?| )$/).test(gap(i))) return;
    let j = i + 1;
    while (j < last && PARTICLES.has(words[j].low) && gap(j) === ' ') j++;
    const { low, to } = words[j];
    if (PARTICLES.has(low)) { if (!/^ ?\|/.test(t.slice(to, to + 2))) why[j] = 'said'; return; } // "mevr. Le"; in "mevr. van |" the name is out already
    if (JOINERS.has(low) || (!letter && TITLES.has(low) && !ALSO_SURNAMES.has(low))) return; // "dhr en mevr", "t.n.v. mevr."
    why[j] = 'said';
  });

  // "Huur Lisa Arts", "Huur dokter |": a title that is a surname too, next to a held word or a value.
  const near = (i: number) =>
    (i > 0 && why[i - 1] !== null && /^[ .-]{1,3}$/.test(gap(i - 1))) || (i < last && why[i + 1] !== null && /^[ .-]{1,3}$/.test(gap(i))) ||
    /\|[ .-]{0,3}$/.test(t.slice(Math.max(0, words[i].from - 4), words[i].from)) || /^[ .-]{0,3}\|/.test(t.slice(words[i].to, words[i].to + 4));
  const touch = (i: number) => { if (why[i] === null && ALSO_SURNAMES.has(words[i].low) && near(i)) why[i] = 'touches'; };
  for (let i = 0; i <= last; i++) touch(i);
  for (let i = last; i >= 0; i--) touch(i);

  // Held words next to each other are one name, with the "van" and "de" in front and between.
  const spans: Span[] = [];
  let unknown = false;
  const joined = (i: number) => gap(i) === ' ' || (words[i].letter && /^[./] ?$/.test(gap(i)));
  for (let i = 0; i <= last; i++) {
    if (why[i] === null) continue;
    let a = i;
    while (a > 0 && why[a - 1] === null && gap(a - 1) === ' ' && PARTICLES.has(words[a - 1].low)) a--;
    if (i - a === 1 && t.slice(words[a].from, words[a].to) === 'van') a = i; // "verjaardag van |": "of", no part of the name
    let b = i;
    let said = false;
    let strange = false;
    for (let k = i; k <= last && (k === i || joined(k - 1)); k++) {
      if (why[k] !== null) { b = k; said = said || why[k] === 'said'; strange = strange || why[k] === 'unknown'; } else if (!PARTICLES.has(words[k].low)) break;
    }
    if (strange && !said) unknown = true;
    spans.push([words[a].from, words[b].to]);
    i = b;
  }
  return { spans: union(spans), unknown };
}

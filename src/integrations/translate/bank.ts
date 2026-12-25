import { END, runs, START, wordsOf, type Span } from './text';
import { ABBREVIATIONS, ALSO_SURNAMES, HONORIFICS, inBankLists, JOINERS, NAMES_TOO, PARTICLES, TITLES } from './words';

// The words of a bank text (rulings S-10, S-11, S-17 and S-23): only words of the lists are sent, in every case, and every
// other word is held back. Nobody has to know what a name looks like. A listed word that is a name as well ("Bank",
// "Zondag") is held when something says that it is one here: a title, a role or a single letter in front of it, or, for the
// titles that are surnames too, a word next to it that is held.

/** "i.v.m.", "a.u.b.", "t/m": letters that are words. In capitals they may be initials, but for "T.N.V." and "T.A.V.". */
const SHORT = new RegExp(`${START}((?:[A-Za-z]\\.){1,5}[A-Za-z]?|[tp]\\/m)${END}`, 'gi');
const AS_TITLE = new Set(['tnv', 'tav']);
/** Vietnamese, Chinese and Indian surnames that are a particle elsewhere: "Nguyen Le". In Dutch none of them is a word. */
const FOREIGN = new Set(['le', 'la', 'du', 'di', 'da', 'do']);

type Why = 'said' | 'touches' | 'unknown' | null;

/**
 * What of a folded bank text is held back, word by word. `taken`: what other rules hold already (in order), names among it.
 * `unknown`: some word is held for no other reason than that no list has it. `plain`: the text itself, for the accents.
 */
export function bankSpans(t: string, taken: readonly Span[], plain: string): { spans: Span[]; unknown: boolean } {
  const words = wordsOf(t, plain);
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
  const letter = (i: number) => /^[a-z]$/.test(words[i].low) && !short.has(words[i].from);

  let n = 0;
  const why: Why[] = words.map((w) => {
    while (n < taken.length && taken[n][1] <= w.from) n++;
    if (n < taken.length && taken[n][0] < w.to) return 'said';
    return short.has(w.from) || inBankLists(w.own.toLowerCase()) ? null : 'unknown';
  });

  words.forEach((w, i) => {
    const one = letter(i);
    if (i === last || !(one || titles.has(w.from) || TITLES.has(w.low)) || !(one ? /^(?:[./] ?| )$/ : /^(?:[.:/] ?| )$/).test(gap(i))) return;
    // The next word, over "van" and "de"
    let j = i + 1;
    while (j < last && PARTICLES.has(words[j].low) && gap(j) === ' ') j++;
    const { low, to } = words[j];
    if (one || titles.has(w.from) || HONORIFICS.has(w.low)) {
      // Behind a real title or a letter it is a name, whatever list it is in.
      if (PARTICLES.has(low)) { if (!/^ ?\|/.test(t.slice(to, to + 2))) why[j] = 'said'; return; } // "mevr. Le"; in "mevr. van |" the name is out already
      if (JOINERS.has(low) || (!one && TITLES.has(low) && !ALSO_SURNAMES.has(low))) return; // "dhr en mevr", "t.n.v. mevr."
      if (one) why[i] = 'said'; // an initial
      why[j] = 'said';
      return;
    }
    // Behind a relation, a profession or a role ordinary words go ("tandarts controle"), up to one that is a name too.
    for (const first = j; j <= last; j++) {
      if (why[j] !== null) { if (j === first) why[j] = 'said'; return; }
      if (NAMES_TOO.has(words[j].low)) { why[j] = 'said'; return; }
      if (j === last || gap(j) !== ' ' || TITLES.has(words[j].low) || JOINERS.has(words[j].low)) return;
    }
  });

  // "Huur Lisa Arts", "Huur dokter |": a title that is a surname too, next to a held word or a value.
  const near = (i: number) =>
    (i > 0 && why[i - 1] !== null && /^[ .-]{1,3}$/.test(gap(i - 1))) || (i < last && why[i + 1] !== null && /^[ .-]{1,3}$/.test(gap(i))) ||
    /\|[ .-]{0,3}$/.test(t.slice(Math.max(0, words[i].from - 4), words[i].from)) || /^[ .-]{0,3}\|/.test(t.slice(words[i].to, words[i].to + 4));
  const touch = (i: number) => { if (why[i] === null && ALSO_SURNAMES.has(words[i].low) && near(i)) why[i] = 'touches'; };
  for (let i = 0; i <= last; i++) touch(i);
  for (let i = last; i >= 0; i--) touch(i);

  const spans = runs(words, {
    held: (i) => why[i] !== null,
    part: (i) => PARTICLES.has(words[i].low),
    joined: (i) => gap(i) === ' ' || (letter(i) && /^[./] ?$/.test(gap(i))),
    tail: (i) => FOREIGN.has(words[i].low) && gap(i - 1) === ' ',
  });
  return { spans, unknown: why.includes('unknown') };
}

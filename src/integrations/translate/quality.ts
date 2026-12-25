import { PLACEHOLDER } from './mask';
import type { TextKind } from './types';

// The free rules that doubt a machine translation. A flagged one goes to the owner's own model (polish.ts); a clean one to
// the classifier's topic check (meaning.ts). Placeholders are no words: names and numbers never count here.
export interface QualityInput { kind: TextKind; source: string; output: string }
/** `unchanged`: nothing was translated; `code`: an abbreviation or unit survived; `cut`: the till cut a word off; `short`: too short for a machine to know what it is. */
export type Flag = 'unchanged' | 'code' | 'cut' | 'short';

const clean = (s: string) => s.replace(PLACEHOLDER, ' ').replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ').trim();
const wordsOf = (s: string) => clean(s).split(/[\s,;:()/]+/).filter(Boolean);
// An abbreviation in capitals, or a word that mixes digits and letters (2L, 500G, A4X).
const CODE = /^(?:[A-Z]{2,}|\d+[A-Za-z]+|[A-Za-z]+\d+[A-Za-z\d]*)$/;
const TILL = /^[A-Z]{5,}$/;
// The pairs of consonants a real word ends in; any other pair at the end of a printed word is where the till cut it off.
const GOOD_ENDINGS = new Set(['ST', 'CH', 'NG', 'ND', 'NT', 'RK', 'LK', 'RT', 'LD', 'MP', 'SH', 'TH', 'CK', 'NK', 'RS', 'RD', 'LS', 'TS', 'NS', 'PS', 'KS', 'MS', 'LT', 'RN', 'LM', 'RM', 'FT', 'XT', 'CT', 'PT', 'SS']);
const isCut = (w: string) => TILL.test(w) && /[^AEIOUY]{2}$/.test(w) && !GOOD_ENDINGS.has(w.slice(-2));

export function flagsOf(i: QualityInput): Flag[] {
  const src = wordsOf(i.source);
  const out = new Set(wordsOf(i.output));
  const flags: Flag[] = [];
  if (clean(i.output).toLowerCase() === clean(i.source).toLowerCase()) flags.push('unchanged');
  if (src.some((w) => CODE.test(w) && out.has(w))) flags.push('code');
  if (i.kind === 'receipt_line' && src.some(isCut)) flags.push('cut');
  if (i.kind === 'receipt_line' && src.length <= 3) flags.push('short');
  return flags;
}

/** A clean result that nearly was flagged: without the classifier to confirm its meaning it counts as flagged. */
export function borderline(i: QualityInput): boolean {
  const src = new Set(wordsOf(i.source).map((w) => w.toLowerCase()));
  const out = wordsOf(i.output).map((w) => w.toLowerCase());
  return wordsOf(i.source).length <= 2 || (out.length > 0 && out.filter((w) => src.has(w)).length / out.length >= 0.5);
}

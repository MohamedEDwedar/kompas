// HTML dir="auto": the direction of a text is its first strong character's (Arabic/Hebrew letters rtl, Latin etc. ltr);
// null when it has none (digits, punctuation), and the caller keeps the UI's direction.
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
export function firstStrongDir(s: string): 'ltr' | 'rtl' | null {
  for (const ch of s) {
    if (RTL.test(ch)) return 'rtl';
    if (LTR.test(ch)) return 'ltr';
  }
  return null;
}
/** A received text (a bank's line, a print) inside a sentence or page of the app: in Arabic it is one run of its own direction, so its numbers and dots stay where they were. */
export const asWritten = (s: string, lang: 'nl' | 'en' | 'ar'): string => (lang === 'ar' ? `\u2068${s}\u2069` : s);

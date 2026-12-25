import { Platform } from 'react-native';
import type { Lang } from '@/state/session';

// `text-align:end` of a paragraph in the UI's own language. An Arabic paragraph ends at the left: the web takes textAlign 'left' for it, but native reads
// textAlign as flow-relative in an RTL paragraph (Android TextLayoutManager.getTextAlignment, iOS swaps the two), so the same end is 'right' there.
export const textEnd = (lang: Lang): 'left' | 'right' => (lang === 'ar' && Platform.OS === 'web' ? 'left' : 'right');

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

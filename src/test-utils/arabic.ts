// Arabic amounts carry two invisible characters (src/lib/format.ts, i18n/numbers.json): a no-break space joins the number
// to يورو, and the Arabic letter mark (U+061C) starts every amount, signed or not (review I1). arText() lets a test write an
// expected Arabic text the way it reads — a plain space before يورو, no mark — and adds them.
const NB = String.fromCharCode(0xa0);
const ALM = String.fromCharCode(0x61c);
const AMOUNT = /(^|[^؜0-9٠-٩٬٫–])([−+]?[0-9٠-٩][0-9٠-٩٬٫]*(?:–[0-9٠-٩][0-9٠-٩٬٫]*)? يورو)/g;
export const arText = (s: string): string => s.replace(/ يورو/g, `${NB}يورو`).replace(AMOUNT, `$1${ALM}$2`);

/** In a line joined with " · ": does a part after the first begin with a digit? Laid out right to left the dot is then beside it, and reads as one more zero (the Arabic zero is a dot). */
export const digitAfterDot = (s: string): boolean => s.split(' · ').slice(1).some((part) => /^[0-9٠-٩]/.test(part.replace(/[\u061c\u200f\u2066-\u2069]/g, '')));
/** The parts of a line that is laid out right to left whatever its first letter: a mark, and each part in an isolate of its own. Null for any other line. */
export const rtlParts = (s: string): string[] | null => (/^\u200f\u2067/.test(s) && s.endsWith('\u2069') ? s.slice(2, -1).split('\u2069 · \u2067') : null);

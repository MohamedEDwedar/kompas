// Arabic amounts carry two invisible characters (src/lib/format.ts, i18n/numbers.json): a no-break space joins the number
// to يورو, and the Arabic letter mark (U+061C) starts every amount, signed or not (review I1). arText() lets a test write an
// expected Arabic text the way it reads — a plain space before يورو, no mark — and adds them.
const NB = String.fromCharCode(0xa0);
const ALM = String.fromCharCode(0x61c);
const AMOUNT = /(^|[^؜0-9٠-٩٬٫–])([−+]?[0-9٠-٩][0-9٠-٩٬٫]*(?:–[0-9٠-٩][0-9٠-٩٬٫]*)? يورو)/g;
export const arText = (s: string): string => s.replace(/ يورو/g, `${NB}يورو`).replace(AMOUNT, `$1${ALM}$2`);

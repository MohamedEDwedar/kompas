// Arabic amounts carry two invisible characters (src/lib/format.ts, i18n/numbers.json): a no-break space joins the number
// to يورو, and the Arabic letter mark (U+061C) goes before a sign. arText() lets a test write an expected Arabic text the way
// it reads — a plain space before يورو, a bare sign — and adds them.
const NB = String.fromCharCode(0xa0);
const ALM = String.fromCharCode(0x61c);
export const arText = (s: string): string => s.replace(/ يورو/g, `${NB}يورو`).replace(/([−+])(?=[٠-٩0-9])/g, `${ALM}$1`);

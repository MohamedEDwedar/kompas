// The only file under src/ that may contain Dutch literals. Every composed sentence
// the UI shows is a named function here, so the string audit can list them.
// Each composer builds the Dutch source and hands it to tr(); the matching rule lives in
// the prototype (prototype/parts/9-i18n.html, 10-extra-i18n.html) and is exported to
// i18n/patterns.json. Dutch plurals are decided here — a regex replacement cannot.
import { tr } from './index';
import { useSession, type Lang } from '@/state/session';
import { formatCents } from '@/lib/money';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const toConfirm = (n: number, lang?: Lang) => tr(`${n} te bevestigen`, lang);
export const seenTimes = (n: number, lastDay: string, lang?: Lang) => tr(`gezien ${n}×, laatste ${lastDay}`, lang);

export const itemCount = (n: number, lang?: Lang) => tr(`${n} artikelen`, lang);
export const receiptCount = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'bon', 'bonnen')}`, lang);
export const receiptsToCheck = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'bon', 'bonnen')} te controleren`, lang);
export const wishesToDecide = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'wens', 'wensen')} te beslissen`, lang);
export const visits = (n: number, lang?: Lang) => tr(`${n} ${plural(n, 'bezoek', 'bezoeken')}`, lang);
export const orders = (n: number, lang?: Lang) => tr(`${n} bestellingen`, lang);
export const senders = (n: number, lang?: Lang) => tr(`${n} afzenders`, lang);
export const sendersFound = (n: number, lang?: Lang) => tr(`${n} afzenders gevonden`, lang);
export const aliases = (n: number, lang?: Lang) => tr(`${n} aliassen`, lang);
export const viewAll = (n: number, lang?: Lang) => tr(`Alle ${n} bekijken`, lang);

export const fixedCostsToConfirm = (n: number, lang?: Lang) => tr(`${n} vaste lasten te bevestigen`, lang);
export const fixedCostLabel = (label: string, lang?: Lang) => tr(`vaste last ${label}`, lang);
export const uncategorised = (n: number, lang?: Lang) => tr(`${n} transacties zonder categorie`, lang);
export const notSeenPeriods = (n: number, lang?: Lang) => tr(`${n} periodes niet gezien`, lang);

export const dayOfCycle = (day: number, total: number, lang?: Lang) => tr(`dag ${day} van ${total}`, lang);
export const stepOf = (step: number, total: number, lang?: Lang) => tr(`Stap ${step} van ${total}`, lang);
export const daysLeft = (n: number, lang?: Lang) => tr(`Nog ${n} dagen`, lang);
export const daysAgo = (n: number, lang?: Lang) => tr(`${n} dagen geleden`, lang);
export const expiresInDays = (n: number, lang?: Lang) => tr(`verloopt over ${n} dagen`, lang);
export const decideInDays = (n: number, lower = false, lang?: Lang) => tr(`${lower ? 'beslis' : 'Beslis'} over ${n} dagen`, lang);
export const daysToPaydayCovered = (n: number, lang?: Lang) => tr(`Nog ${n} dagen tot salaris. Vaste lasten zijn gedekt.`, lang);
export const perDayUntilPayday = (amount: string, days: number, lang?: Lang) => tr(`${amount} per dag, nog ${days} dagen tot salaris`, lang);
export const updatedAt = (time: string, lang?: Lang) => tr(`bijgewerkt ${time}`, lang);
// dayLabel is the Dutch day label from formatDay()/relativeDay() (src/lib/dates.ts), e.g. "24 sep" —
// tr() applies the /\bverwacht\b/g rule and tokenises the day label the same way it already does for
// seenTimes()'s lastDay argument.
export const expectedOn = (dayLabel: string, lang?: Lang) => tr(`verwacht ${dayLabel}`, lang);

// Today screen (Task 7). dayLabel arguments are the Dutch source (e.g. relativeDay(iso, now, 'nl')
// or formatDay(iso, 'nl')), not the already-translated text — tr() needs the Dutch sentence whole,
// as extracted verbatim from the prototype (e.g. "gisteren · 2 rekeningen", "salaris 24 sep"), to hit
// the exact dictionary match. None of these have a prototype pattern rule for arbitrary numbers (only
// the demo's own values are extracted), so an out-of-demo count degrades to a partly-untranslated
// token pass; see i18n.test.ts for the values this is verified against.
export const accountsCount = (n: number, dayLabel?: string, lang?: Lang) =>
  dayLabel ? tr(`${dayLabel} · ${n} ${plural(n, 'rekening', 'rekeningen')}`, lang) : tr(`${n} ${plural(n, 'rekening', 'rekeningen')}`, lang);
export const paydayOn = (dayLabel: string, lang?: Lang) => tr(`salaris ${dayLabel}`, lang);
export const belowZero = (cents: number, lang?: Lang) => tr(`Je zit ${formatCents(cents, { whole: true })} onder nul deze periode`, lang);
export const notUpdatedSince = (days: number, lang?: Lang) => tr(`niet bijgewerkt sinds ${days} ${plural(days, 'dag', 'dagen')}`, lang);
export const shortfall = (cents: number, lang?: Lang) => tr(`${formatCents(cents, { whole: true })} tekort`, lang);
// The Today "Te bevestigen" chip's plain count ("3 vaste lasten"), distinct from fixedCostsToConfirm's
// longer "... te bevestigen" phrase used elsewhere.
export const fixedCostsCount = (n: number, lang?: Lang) => tr(`${n} vaste lasten`, lang);
// label is the raw (Dutch) commitment label from data (e.g. "Huur"); dayLabel is its Dutch due-date source.
export const commitmentDue = (label: string, dayLabel: string, lang?: Lang) => tr(`${label}, ${dayLabel}`, lang);

// Tab and filter badges: "<label> · <count>". Only these labels have a rule.
export type BadgeLabel = 'Te controleren' | 'Actief' | 'Voorgesteld' | 'Geblokkeerd' | 'E-mail' | 'Vaste lasten';
export const tabBadge = (label: BadgeLabel, n: number, lang?: Lang) => tr(`${label} · ${n}`, lang);
export const confirmAllHighConfidence = (n: number, lang?: Lang) => tr(`Bevestig alles met hoge zekerheid (${n})`, lang);
export const inboxUnread = (n: number, lang?: Lang) => tr(`Inbox, ${n} ongelezen`, lang);
export const moreItems = (n: number, lang?: Lang) => tr(`… ${n} meer`, lang);

// PaceRuler's accessibility label. Ports a prototype JS-function rule that tr() cannot apply:
// i18n/patterns.json marks /^(.+), (\d+) van (\d+) euro, (.+)$/ as the "(function)" sentinel
// (prototype/parts/9-i18n.html:40, 8-ar.html:38), so src/i18n/index.ts skips it at runtime.
const RULER_STATUS_WORD: Record<Lang, Record<'fine' | 'tight' | 'over', string>> = {
  nl: { fine: 'op schema', tight: 'voor op schema', over: 'over' },
  en: { fine: 'on track', tight: 'ahead of pace', over: 'over' },
  ar: { fine: 'على المسار', tight: 'متقدّم', over: 'تجاوز' },
};
export const rulerLabel = (category: string, spentEuros: number, limitEuros: number, status: 'fine' | 'tight' | 'over', lang: Lang = useSession.getState().lang): string => {
  const cat = tr(category, lang);
  const word = RULER_STATUS_WORD[lang][status];
  if (lang === 'ar') return `${cat}، ${spentEuros} من ${limitEuros} يورو، ${word}`;
  if (lang === 'en') return `${cat}, ${spentEuros} of ${limitEuros} euro, ${word}`;
  return `${cat}, ${spentEuros} van ${limitEuros} euro, ${word}`;
};

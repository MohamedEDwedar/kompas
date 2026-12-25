import { addDays, monthlyOn } from '@/lib/dateMath';
import { latinDigits, parseEndDate } from '@/lib/parseDay';

// "When?" on Can I afford it (Clarity C7): the day the owner types, in English, Dutch or Arabic whatever the app's language. Word tables, no AI
// call on a tap. A word that is not in them makes the whole text unreadable, so that a half-read date never gives an answer about another day. Pure.

/** Case, Arabic vowel marks, and the spellings typed without hamza, final ya or ta marbuta do not matter; nor do the marks a copied Arabic text brings along. */
const fold = (s: string) => s.toLowerCase().replace(/[\u064b-\u065f\u0640\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
const set = (...words: string[]) => new Set(words.map(fold));
/** Each word → the number of its row. */
const rows = (...r: string[][]) => new Map(r.flatMap((words, i) => words.map((w) => [fold(w), i] as const)));

const WEEKDAYS = rows( // a week starts on Monday
  ['monday', 'maandag', 'الاثنين'], ['tuesday', 'dinsdag', 'الثلاثاء'], ['wednesday', 'woensdag', 'الأربعاء'], ['thursday', 'donderdag', 'الخميس'],
  ['friday', 'vrijdag', 'الجمعة'], ['saturday', 'zaterdag', 'السبت'], ['sunday', 'zondag', 'الأحد'],
);
const MONTHS = rows(
  ['january', 'januari', 'jan', 'يناير'], ['february', 'februari', 'feb', 'فبراير'], ['march', 'mar', 'maart', 'mrt', 'مارس'], ['april', 'apr', 'أبريل'],
  ['may', 'mei', 'مايو', 'ماي'], ['june', 'juni', 'jun', 'يونيو'], ['july', 'juli', 'jul', 'يوليو'], ['august', 'augustus', 'aug', 'أغسطس'],
  ['september', 'sept', 'sep', 'سبتمبر'], ['october', 'oct', 'oktober', 'okt', 'أكتوبر'], ['november', 'nov', 'نوفمبر'], ['december', 'dec', 'ديسمبر'],
);
const TODAY = set('today', 'vandaag', 'اليوم');
const TOMORROW = set('tomorrow', 'morgen', 'غدا');
const WEEK = set('week', 'الأسبوع');
const MONTH = set('month', 'maand', 'الشهر');
const WEEKEND_AR = new RegExp(`(?:${fold('عطلة')} )?${fold('نهاية الأسبوع')}`);
// With a week or a month all three say the next one. With a weekday only the first means next week (rulings C-5, C-6, C-10):
const NEXT = set('next', 'volgende', 'volgend'); // that day in next week
const COMING = set('coming', 'komende', 'komend', 'aankomende', 'aankomend', 'aanstaande', 'aanstaand'); // the first one after today; the word alone can be today
const NEXT_AR = set('القادم', 'القادمة', 'المقبل', 'المقبلة'); // the first one after today
const FILLER = set('this', 'on', 'in', 'at', 'the', 'of', 'op', 'dit', 'deze', 'de', 'het', 'هذا', 'هذه', 'يوم', 'في', 'من');

/** The day as written, today or not, or null. Every day of the calendar goes through parseEndDate, the reader of the app's other date fields. */
function readDay(text: string, today: string): string | null {
  const [y, m] = today.split('-').map(Number);
  const on = (year: number, month: number, day: number) => parseEndDate(`${day}-${month}-${String(year).padStart(4, '0')}`);
  // Without a year: the next time that day comes. 29 February may not come this year or the next.
  const nextTime = (month: number, day: number) => [on(y, month, day), on(y + 1, month, day)].find((d) => d != null && d >= today) ?? null;

  const words = text.split(/[\s,،]+/).filter((w) => w && !FILLER.has(w)).join(' ').replace(WEEKEND_AR, 'weekend');
  if (/^[\d\s./-]+$/.test(words)) {
    const short = /^(\d{1,2})[-/.](\d{1,2})$/.exec(words);
    return short ? nextTime(Number(short[2]), Number(short[1])) : parseEndDate(words);
  }

  const tokens = words.split(/[\s./-]+/).filter(Boolean);
  const core = tokens.filter((w) => !NEXT.has(w) && !COMING.has(w) && !NEXT_AR.has(w));
  const modifiers = tokens.length - core.length;
  if (modifiers > 1) return null;
  const has = (words: Set<string>) => tokens.some((w) => words.has(w));

  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 Monday … 6 Sunday
  if (core.length === 1) {
    const [word] = core;
    if (!modifiers && TODAY.has(word)) return today;
    if (!modifiers && TOMORROW.has(word)) return addDays(today, 1);
    if (modifiers && WEEK.has(word)) return addDays(today, 7);
    if (modifiers && MONTH.has(word)) return monthlyOn(y, m + 1, 1);
    if (word === 'weekend') { // its Saturday; on Sunday that was yesterday, so this weekend is today. "Komend weekend" is after today
      const saturday = 5 - weekday;
      return addDays(today, Math.max(0, saturday + (has(COMING) ? (saturday <= 0 ? 7 : 0) : modifiers * 7)));
    }
    if (WEEKDAYS.has(word)) {
      const thisWeek = WEEKDAYS.get(word)! - weekday; // the days from today to that day of this week, below zero when it has passed
      if (has(NEXT)) return addDays(today, thisWeek + 7);
      return addDays(today, thisWeek > 0 || (thisWeek === 0 && !modifiers) ? thisWeek : thisWeek + 7);
    }
  }

  // "Next week Friday" is what "next Friday" means here (C-5). "Coming week" can be this one.
  const [day, week] = WEEKDAYS.has(core[0]) ? core : [core[1], core[0]];
  if (core.length === 2 && modifiers && !has(COMING) && WEEK.has(week) && WEEKDAYS.has(day)) return addDays(today, WEEKDAYS.get(day)! - weekday + 7);

  const months = core.filter((w) => MONTHS.has(w));
  const years = core.filter((w) => /^\d{4}$/.test(w));
  const days = core.filter((w) => /^\d{1,2}(st|nd|rd|th|e|ste|de)?$/.test(w));
  if (months.length !== 1 || years.length > 1 || days.length > 1 || 1 + years.length + days.length !== core.length) return null;
  if (modifiers && years.length + days.length) return null;
  const month = MONTHS.get(months[0])! + 1;
  if (days.length) return years.length ? on(Number(years[0]), month, parseInt(days[0], 10)) : nextTime(month, parseInt(days[0], 10));
  // A month alone is its first day, the next time it comes; the month that is running is today, but "next October" in October is not.
  const first = years.length ? on(Number(years[0]), month, 1) : monthlyOn(month > m || (month === m && !modifiers) ? y : y + 1, month, 1);
  return first?.slice(0, 7) === today.slice(0, 7) ? today : first;
}

/**
 * `on`: the day to answer for; a day that has passed stays as it was typed (the answer then starts today). Only an empty field is understood
 * without a day, and no day means this period. Not understood is no answer (P-7), so there is no `on` to read (C-9).
 * `tooFar`: the day that was read, further than a year from `today`: no answer either.
 */
export type When = { understood: true; on: string | null } | { understood: false; tooFar?: string };

/** `today`: an Amsterdam day. */
export function parseWhen(text: string, today: string): When {
  const typed = fold(latinDigits(text)).trim();
  if (!typed) return { on: null, understood: true };
  const day = readDay(typed, today);
  if (day?.length !== 10) return { understood: false }; // null, or a year like 0001
  const [y, m, d] = today.split('-').map(Number);
  return day <= monthlyOn(y, m + 12, d) ? { on: day, understood: true } : { understood: false, tooFar: day };
}

// ---- A question to the Assistant -------------------------------------------------------------------------------------
// It answers for today before the model has read the question, so a question about another day, a shared thing or more than one payment must be seen here. These only say
// whether there is something of the kind; too often does no harm (the model then looks it up itself), too seldom starts from the wrong answer.

const NUMBER = /^\d{1,2}(st|nd|rd|th|e|ste|de)?$|^\d{4}$/;
/** Names and verbs too, so they count only beside a number or after a word of time: "May I", "for Jan". */
const TWO_WAYS = set('may', 'mar', 'march', 'jan', 'april', 'june', 'august');
const BEFORE_MONTH = set('in', 'by', 'before', 'until', 'till', 'since', 'end', 'mid', 'early', 'late', 'next', 'this', 'begin', 'eind', 'half', 'tot', 'vanaf', 'volgende', 'komende', 'في');
const ALWAYS = set('weekend', 'overmorgen', 'غد', 'payday', 'christmas', 'kerst', 'kerstmis', 'summer', 'zomer');
/** "In three weeks", "na mijn salaris": these up to two words before one of LATER_ON. */
const FROM_NOW = set('in', 'over', 'within', 'after', 'na', 'binnen', 'بعد', 'خلال');
const UNITS = set('day', 'days', 'week', 'weeks', 'month', 'months', 'year', 'years', 'dag', 'dagen', 'weken', 'maand', 'maanden', 'jaar', 'jaren',
  'يومين', 'أيام', 'أسبوع', 'الأسبوع', 'أسبوعين', 'أسابيع', 'شهر', 'الشهر', 'شهرين', 'أشهر', 'سنة', 'السنة', 'سنتين', 'سنوات', 'العام');
const INCOME = set('salary', 'paycheck', 'salaris', 'loon', 'salarisdag', 'الراتب', 'راتبي');
/** "From my next salary", "als mijn salaris binnen is": these up to two words before the income, or one of NEXT_AR behind it. "Is my salary enough?" is about today. */
const ONCE_IN = set('from', 'when', 'once', 'next', 'van', 'als', 'zodra', 'wanneer', 'volgende', 'komende', 'من', 'عند', 'عندما', 'لما');
const SHARING = set('share', 'shared', 'sharing', 'split', 'splitting', 'half', 'together', 'partner', 'wife', 'husband', 'girlfriend', 'boyfriend', 'roommate', 'both',
  'delen', 'deel', 'gedeeld', 'gedeelde', 'splitsen', 'helft', 'samen', 'vriendin', 'huisgenoot', 'allebei', 'نصف', 'النصف', 'نتقاسم', 'نتشارك', 'مشترك', 'مشتركة', 'معا', 'شريكي', 'شريكتي', 'زوجتي', 'زوجي');

/** The question folded, without its amounts: "€ 12.12" is no day and "€ 2027" no year. */
const withoutAmounts = (question: string) => fold(latinDigits(question)).replace(/(?:€|\beuros?\b|\beur\b|يورو)\s*\d[\d.,٫٬]*|\d[\d.,٫٬]*\s*(?:€|euros?\b|eur\b|يورو)/g, ' ').replace(WEEKEND_AR, 'weekend');
const wordsOf = (text: string) => text.split(/[\s.,;:!?'"()/@&+*_“”‘’،؛؟€-]+/).filter(Boolean);

/** The question is about another day than today, or a while from now. */
export function mentionsWhen(question: string): boolean {
  const text = withoutAmounts(question);
  if (/(?:^|[^\d./-])(?:\d{4}-\d{1,2}-\d{1,2}|(?:0?[1-9]|[12]\d|3[01])[-/](?:0?[1-9]|1[0-2])(?:[-/]\d{2,4})?)(?![\d/-])/.test(text)) return true;
  const words = wordsOf(text);
  return words.some((w, i) => {
    const one = words[i - 1] ?? '', two = words[i - 2] ?? '', after = words[i + 1] ?? '';
    if (ALWAYS.has(w) || WEEKDAYS.has(w) || /^20\d\d$/.test(w)) return true;
    if (TOMORROW.has(w)) return !['goede', 'goeie', 'good'].includes(one);
    if (MONTHS.has(w)) return !TWO_WAYS.has(w) || BEFORE_MONTH.has(one) || NUMBER.test(one) || NUMBER.test(after) || (one === 'of' && NUMBER.test(two));
    if (UNITS.has(w) && [one, after].some((x) => NEXT.has(x) || COMING.has(x) || NEXT_AR.has(x))) return true;
    if (/^\d{1,2}(st|nd|rd|th|e|ste|de)$/.test(w)) return true; // the 24th
    if (w === 'paid' && ['get', 'm', 'am'].includes(one)) return true; // when I'm paid
    if (INCOME.has(w) && (ONCE_IN.has(one) || ONCE_IN.has(two) || NEXT_AR.has(after))) return true;
    return (UNITS.has(w) || INCOME.has(w)) && (FROM_NOW.has(one) || FROM_NOW.has(two));
  });
}

/** Somebody shares the thing: the household, or a part of the price. */
export const mentionsSharing = (question: string): boolean => {
  const text = withoutAmounts(question);
  return /50\s*\/\s*50/.test(text) || wordsOf(text).some((w) => SHARING.has(w));
};

const COUNTS = set('two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'dozen', 'couple', 'few', 'several', 'times', 'twice', 'x',
  'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen', 'tien', 'elf', 'twaalf', 'dozijn', 'paar', 'enkele', 'keer',
  'اثنين', 'اثنان', 'اثنتين', 'ثلاث', 'ثلاثة', 'أربع', 'أربعة', 'خمس', 'خمسة', 'ست', 'ستة', 'سبع', 'سبعة', 'ثماني', 'ثمانية', 'تسع', 'تسعة', 'عشر', 'عشرة', 'عدة', 'بضع', 'مرات', 'مرتين', 'تذكرتين');
/** "€ 2 duizend": the amount goes on in a word. */
const THOUSANDS = set('k', 'grand', 'mille', 'hundred', 'thousand', 'million', 'honderd', 'duizend', 'miljoen', 'مائة', 'مئة', 'ألف', 'آلاف', 'مليون');
const EVERY = set('per', 'pp', 'pm', 'each', 'every', 'apiece', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'annual', 'annually', 'subscription', 'subscriptions', 'membership', 'rent', 'mortgage', 'lease', 'leasing', 'instalment', 'instalments', 'installment', 'installments',
  'elk', 'elke', 'ieder', 'iedere', 'stuk', 'dagelijks', 'wekelijks', 'wekelijkse', 'maandelijks', 'maandelijkse', 'jaarlijks', 'jaarlijkse', 'huur', 'hypotheek', 'abonnement', 'abonnementen', 'lidmaatschap', 'leasen', 'termijn', 'termijnen', // words, not a category key
  'كل', 'لكل', 'يوميا', 'أسبوعيا', 'شهريا', 'شهري', 'شهرية', 'سنويا', 'سنوي', 'سنوية', 'بالشهر', 'اشتراك', 'الاشتراك', 'قسط', 'أقساط', 'بالتقسيط', 'إيجار');
const AN = set('a', 'an', 'een');

/** The amount is not one single payment, or only a part of the number that was typed: a number of things, "per month", "€ 2k" (C-21). "One" and "een" say nothing. */
export function mentionsMore(question: string): boolean {
  const all = fold(latinDigits(question));
  if (/\d(?!(?:st|nd|rd|th|e|ste|de|eur|euros?)(?![a-z]))[a-z]/.test(all) || /\/\s*(?:m|mo|mnd|month|maand|w|wk|week|y|yr|j|jr|year|jaar)(?![a-z])/.test(all)) return true;
  const words = wordsOf(withoutAmounts(question));
  // "p.m." falls apart into its letters.
  return words.some((w, i) => /^\d/.test(w) || (w === 'p' && /^[mwj]$/.test(words[i + 1] ?? '')) || COUNTS.has(w) || THOUSANDS.has(w) || EVERY.has(w) || (UNITS.has(w) && AN.has(words[i - 1] ?? '')));
}

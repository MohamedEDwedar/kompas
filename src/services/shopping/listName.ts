import { MONTH_ABBR, rawDayMonth } from '@/lib/dates';
import { tr, trName } from '@/i18n';
import type { Lang } from '@/state/session';
import { periodFor, type Rhythm } from '@/engine/shopping';

type Period = { rhythm: Rhythm; startsOn: string; endsOn: string };

/** The period in the English source notation: "4 Oct", "14–20 Sep", "31 Aug – 6 Sep", "Sep" (tr() translates it). */
function rawPeriod({ rhythm, startsOn, endsOn }: Period): string {
  if (rhythm === 'month') return MONTH_ABBR[Number(startsOn.slice(5, 7)) - 1];
  if (startsOn === endsOn) return rawDayMonth(endsOn);
  const sameMonth = startsOn.slice(0, 7) === endsOn.slice(0, 7);
  return sameMonth ? `${Number(startsOn.slice(8))}–${rawDayMonth(endsOn)}` : `${rawDayMonth(startsOn)} – ${rawDayMonth(endsOn)}`;
}

/** The period as the list frames word it: "today" for today's one-day list, else the translated range. */
export function periodLabel(p: Period, today: string, lang: Lang): string {
  return tr(p.rhythm !== 'month' && p.startsOn === p.endsOn && p.endsOn === today ? 'today' : rawPeriod(p), lang);
}

const WORD: Record<Rhythm, string> = { day: 'Daily', week: 'Weekly', month: 'Monthly', once: 'Shopping' };
const LANGS: Lang[] = ['en', 'nl', 'ar'];

/** What a new list is called: the rhythm's word and its period ("Weekly 14–20 Sep"), in the app language. Latin digits always, so one period has one name. */
export function autoListName(rhythm: Rhythm, startsOn: string, endsOn: string, lang: Lang): string {
  return tr(`${WORD[rhythm]} ${rawPeriod({ rhythm, startsOn, endsOn })}`, lang, 'latn');
}

/** The name a list created on `today` gets: the auto name of the period `today` falls in. */
export function newListName(rhythm: Rhythm, today: string, lang: Lang): string {
  const { startsOn, endsOn } = periodFor(rhythm, today);
  return autoListName(rhythm, startsOn, endsOn, lang);
}

/** The language a list's name is the auto name of its own period in (null for a name the owner typed). */
export function autoNameLang(l: Period & { name: string }): Lang | null {
  return LANGS.find((lang) => autoListName(l.rhythm, l.startsOn, l.endsOn, lang) === l.name) ?? null;
}

/** A list's name for display: an auto name follows the app language, a typed name is shown as written. */
export function listTitle(l: Period & { name: string }, lang: Lang): string {
  return autoNameLang(l) ? autoListName(l.rhythm, l.startsOn, l.endsOn, lang) : trName(l.name, lang);
}

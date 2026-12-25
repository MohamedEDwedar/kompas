import { addDays, amsterdamYearMonth, daysBetween } from '@/lib/dateMath';
import { CATEGORY_KEY } from '@/lib/categoryKeys';

// Clarity C1, decision 6: the optional contract facts of a fixed cost. Pure.
export const FIXED_TYPES = ['energy', 'health_insurance', 'phone', 'internet', 'insurance', 'rent', 'subscription', 'other'] as const;
export type FixedType = (typeof FIXED_TYPES)[number];
export const isFixedType = (v: unknown): v is FixedType => typeof v === 'string' && (FIXED_TYPES as readonly string[]).includes(v);

/** Contract dates, or the owner's own or edited row: certain. Read from history or converted: likely. */
export function certainOf(detectedJson: string | null, c: { startDate?: string | null; endDate?: string | null }): boolean {
  if (c.startDate || c.endDate) return true;
  try {
    const d = JSON.parse(detectedJson ?? 'null') as { edited?: boolean; manual?: boolean } | null;
    return !d || !!d.edited || !!d.manual;
  } catch {
    return true;
  }
}

/** The merchant keys of a converted potje and of a seeded calendar cost: no bank payment matches them. */
export const ESTIMATE_KEY = /^(provision|calendar):/;
/**
 * An estimate: a converted potje or a seeded calendar cost, until the bank's debit joins it and gives its own key. The owner's edit does not end it: the
 * amount may be better, but the bank has still shown no bill. Not a monthly one, nor one for which the owner sets nothing aside: they would count nowhere.
 */
export const estimateOf = (c: { merchantKey?: string | null; detectedJson?: string | null; cadence: 'monthly' | 'quarterly' | 'yearly'; reserveCents?: number | null }): boolean =>
  ESTIMATE_KEY.test(c.merchantKey ?? '') && c.cadence !== 'monthly' && !(c.reserveCents === 0 && !!notesOf(c.detectedJson ?? null).edited);

/**
 * What the plan itself noted in detected_json, beside the facts of detection. `edited`: the owner saved the cost. `joined`: the day the bank's debit joined
 * a cost that was in the plan without one. `guessed`: its amount was the calendar's then, and became the bank's.
 */
export function notesOf(detectedJson: string | null): { edited?: true; joined?: string; guessed?: true } {
  try {
    const d = JSON.parse(detectedJson ?? 'null') as { edited?: unknown; joined?: unknown; guessed?: unknown } | null;
    return { ...(d?.edited === true && { edited: true as const }), ...(typeof d?.joined === 'string' && { joined: d.joined }), ...(d?.guessed === true && { guessed: true as const }) };
  } catch {
    return {};
  }
}

/** The recurring-kind fan-out's contract answer (kept in a fixed cost's detected_json). */
export const CONTRACT_GUESSES = ['energy', 'health_insurance', 'phone', 'internet', 'other_insurance', 'other_contract', 'none'] as const;
export type ContractGuess = (typeof CONTRACT_GUESSES)[number];

export const DEFAULT_NOTICE_DAYS = 30;
const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The last day notice can be given: the end date minus the notice period. */
export const noticeDeadline = (endDate: string, noticeDays: number): string => addDays(endDate, -noticeDays);
/** The two reminders: 14 days before the notice deadline, and on it. */
export const contractAlertDates = (endDate: string, noticeDays: number): [string, string] => {
  const deadline = noticeDeadline(endDate, noticeDays);
  return [addDays(deadline, -14), deadline];
};
/** Dutch health insurance always runs to 31 December. */
export const healthInsuranceEnd = (now: Date): string => `${amsterdamYearMonth(now)[0]}-12-31`;
/** Health insurance can be switched from 12 November to 31 December; other types have no window. */
export function switchWindow(type: string | null, now: Date): { from: string; to: string } | null {
  return type === 'health_insurance' ? { from: `${amsterdamYearMonth(now)[0]}-11-12`, to: healthInsuranceEnd(now) } : null;
}

/** monthly: no end date; expiring: from 60 days before the notice deadline; deadline_passed after it; ended once the end date is behind us. */
export function contractStatus(c: { endDate: string | null; noticeDays: number | null }, now: Date): 'monthly' | 'ok' | 'expiring' | 'deadline_passed' | 'ended' {
  if (!c.endDate) return 'monthly';
  if (c.endDate < localIso(now)) return 'ended';
  const left = daysBetween(localIso(now), noticeDeadline(c.endDate, c.noticeDays ?? DEFAULT_NOTICE_DAYS));
  return left < 0 ? 'deadline_passed' : left <= 60 ? 'expiring' : 'ok';
}

// Known providers (name as shown, what it is). A plain table: a new provider is one line.
const KNOWN: { re: RegExp; type: FixedType; name: string }[] = [
  { re: /vattenfall/i, type: 'energy', name: 'Vattenfall' }, { re: /\beneco\b/i, type: 'energy', name: 'Eneco' }, { re: /essent/i, type: 'energy', name: 'Essent' },
  { re: /greenchoice/i, type: 'energy', name: 'Greenchoice' }, { re: /\bengie\b/i, type: 'energy', name: 'Engie' }, { re: /oxxio/i, type: 'energy', name: 'Oxxio' },
  { re: /budget\s?energie/i, type: 'energy', name: 'Budget Energie' }, { re: /\bnle\b|nederlandse\s+energie/i, type: 'energy', name: 'NLE' },
  { re: /\bkpn\b/i, type: 'phone', name: 'KPN' }, { re: /odido|t-?mobile/i, type: 'phone', name: 'Odido' }, { re: /vodafone/i, type: 'phone', name: 'Vodafone' },
  { re: /lebara/i, type: 'phone', name: 'Lebara' }, { re: /simyo/i, type: 'phone', name: 'Simyo' }, { re: /\bben\b/i, type: 'phone', name: 'Ben' }, { re: /hollandsnieuwe/i, type: 'phone', name: 'Hollandsnieuwe' },
  { re: /ziggo/i, type: 'internet', name: 'Ziggo' }, { re: /\bdelta\b/i, type: 'internet', name: 'Delta' }, { re: /xs4all/i, type: 'internet', name: 'XS4ALL' }, { re: /youfone/i, type: 'internet', name: 'Youfone' },
  { re: /zilveren\s+kruis/i, type: 'health_insurance', name: 'Zilveren Kruis' }, { re: /\bcz\b/i, type: 'health_insurance', name: 'CZ' }, { re: /\bvgz\b/i, type: 'health_insurance', name: 'VGZ' },
  { re: /menzis/i, type: 'health_insurance', name: 'Menzis' }, { re: /\bditzo\b/i, type: 'health_insurance', name: 'Ditzo' }, { re: /\bohra\b/i, type: 'health_insurance', name: 'OHRA' }, { re: /\bona\b/i, type: 'health_insurance', name: 'ONA' },
  { re: /univ[eé]/i, type: 'insurance', name: 'Univé' }, { re: /\banwb\b/i, type: 'insurance', name: 'ANWB' }, { re: /centraal\s+beheer/i, type: 'insurance', name: 'Centraal Beheer' },
  { re: /nationale[-\s]nederlanden/i, type: 'insurance', name: 'Nationale-Nederlanden' }, { re: /interpolis/i, type: 'insurance', name: 'Interpolis' }, { re: /\basr\b/i, type: 'insurance', name: 'a.s.r.' },
];
const OF_GUESS: Partial<Record<ContractGuess, FixedType>> = { energy: 'energy', health_insurance: 'health_insurance', phone: 'phone', internet: 'internet', other_insurance: 'insurance', other_contract: 'other' };

/**
 * What a detected fixed cost is suggested to be: Jev's answer when it is at its act band, else a known provider's name, else the
 * category (rent in Housing by its name, Insurance, Subscriptions). Only a type and a provider — never an end date.
 */
export function suggestContract(c: { label: string; categoryKey: string; guess?: ContractGuess | null; guessIsSure?: boolean }): { type: FixedType | null; provider: string | null } {
  const known = KNOWN.find((k) => k.re.test(c.label));
  const guessed = c.guessIsSure && c.guess ? OF_GUESS[c.guess] : undefined;
  if (guessed) return { type: guessed, provider: known?.name ?? null };
  if (known) return { type: known.type, provider: known.name };
  if (c.categoryKey === CATEGORY_KEY.housing && /\b(huur|rent)\b/i.test(c.label)) return { type: 'rent', provider: null };
  if (c.categoryKey === CATEGORY_KEY.insurance) return { type: 'insurance', provider: null };
  if (c.categoryKey === CATEGORY_KEY.subscriptions) return { type: 'subscription', provider: null };
  return { type: null, provider: null };
}

/** The "with an end date" list: nearest notice deadline first; fixed costs already ended last. */
export function byNextNotice<T extends { endDate: string | null; noticeDays: number | null }>(rows: T[], today: string): T[] {
  const key = (r: T) => (r.endDate! < today ? `1${r.endDate}` : `0${noticeDeadline(r.endDate!, r.noticeDays ?? DEFAULT_NOTICE_DAYS)}`);
  return rows.filter((r) => r.endDate).sort((a, b) => key(a).localeCompare(key(b)));
}

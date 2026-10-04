import { addDays, daysBetween } from '@/lib/dateMath';

export type Rhythm = 'day' | 'week' | 'month' | 'once';

/** The list period a day falls in: day/once the day itself, week Monday-Sunday, month 1st-last. Whole calendar days (no DST maths). */
export function periodFor(rhythm: Rhythm, day: string): { startsOn: string; endsOn: string } {
  if (rhythm === 'day' || rhythm === 'once') return { startsOn: day, endsOn: day };
  if (rhythm === 'week') {
    const startsOn = addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
    return { startsOn, endsOn: addDays(startsOn, 6) };
  }
  const [y, m] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const ym = day.slice(0, 7);
  return { startsOn: `${ym}-01`, endsOn: `${ym}-${String(last).padStart(2, '0')}` };
}

export interface RhythmInput { productId: number; dates: string[] } // distinct purchase days, ascending, last 12 months
export interface Suggestion { productId: number; intervalDays: number; daysSince: number }

/** Products bought on >= 3 days whose median gap has nearly (0.8x) elapsed, most overdue first. */
export function rhythmSuggestions(inputs: RhythmInput[], today: string, exclude: ReadonlySet<number>, max = 8): Suggestion[] {
  const out: (Suggestion & { ratio: number })[] = [];
  for (const { productId, dates } of inputs) {
    if (dates.length < 3 || exclude.has(productId)) continue;
    const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d)).sort((a, b) => a - b);
    const mid = gaps.length >> 1;
    const intervalDays = Math.round(gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2);
    const daysSince = daysBetween(dates[dates.length - 1], today);
    if (intervalDays > 0 && daysSince >= 0.8 * intervalDays) out.push({ productId, intervalDays, daysSince, ratio: daysSince / intervalDays });
  }
  return out.sort((a, b) => b.ratio - a.ratio || a.productId - b.productId).slice(0, max).map(({ ratio: _r, ...s }) => s);
}

import { addDays, daysBetween } from '@/lib/dateMath';
import { paidWindowDays } from './paidWindow';

// One firm can be paid from a joint account and from my own (C8, J-3): 45 from the one and 20 from the other are two things, but the rent that moves from the one to the other is one. The bank gives both
// the same payee, so the days and the amounts say which it is. Pure.

/** A payment of a fixed cost, or money of an income. `cents` above zero. `joint`: on an account that is joint now. */
export interface SeriesRow { id: number; day: string; cents: number; joint: boolean }
export interface Series { cents: number; cadence: string }
export type SeriesKind = 'commitment' | 'income';

const APART = 0.15; // as the detector: amounts of one series are at most this far from each other
/** Two payments nearer than this are not of two bills of one series. */
const HALF: Record<string, number> = { monthly: 15, fourweekly: 14, quarterly: 45, yearly: 180 };
const PERIOD: Record<string, number> = { monthly: 31, fourweekly: 28, quarterly: 92, yearly: 366 };

const fits = (s: Series, r: SeriesRow): boolean => Math.abs(r.cents - s.cents) <= APART * s.cents;
const near = (s: Series, a: SeriesRow, b: SeriesRow): boolean => Math.abs(daysBetween(a.day, b.day)) <= (HALF[s.cadence] ?? 0);

/**
 * Whether a payment is one of this series all the same, though the series is of the other kind of account. `rows`: its payments so far. Not when the other account paid in that very bill's time: both pay
 * then. Else when it is about the amount, or when the other account has missed a bill since its last one, so that this account pays it now, at another amount. Money that comes in only by its amount: what
 * Sara pays me back is not what she puts on the joint account.
 */
export function paysToo(kind: SeriesKind, s: Series, rows: readonly SeriesRow[], row: SeriesRow): boolean {
  const others = rows.filter((r) => r.joint !== row.joint);
  if (others.some((r) => near(s, r, row))) return false;
  if (fits(s, row)) return true;
  if (kind === 'income') return false;
  const missed = addDays(row.day, -((PERIOD[s.cadence] ?? 0) + paidWindowDays(s.cadence === 'monthly' ? 'monthly' : 'yearly')));
  return others.every((r) => r.day < missed);
}

/**
 * Which kind of account a series is of that was found before the account was marked: that of its newest payment of about its amount. `leave`: the payments that are not of it: of the other kind of account,
 * and in the time of one of its own bills, or beside those at another amount.
 */
export function ofWhichAccount(kind: SeriesKind, s: Series, rows: readonly SeriesRow[]): { joint: boolean; leave: number[] } {
  const sorted = [...rows].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id), newest = sorted.filter((r) => fits(s, r)).at(-1) ?? sorted.at(-1);
  if (!newest) return { joint: false, leave: [] };
  const mine = rows.filter((r) => r.joint === newest.joint), others = rows.filter((r) => r.joint !== newest.joint);
  const beside = (r: SeriesRow) => mine.some((m) => near(s, m, r)), two = kind === 'income' || others.some(beside);
  return { joint: newest.joint, leave: others.filter((r) => beside(r) || (two && !fits(s, r))).map((r) => r.id) };
}

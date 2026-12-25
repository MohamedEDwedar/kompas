import type { Cycle } from './cycle';

/** Money between a joint account and an account of one person that counts for them. Above zero: put on it; below zero: taken out. */
export interface Transfer { id: number; day: string; cents: number }
/** A payment from the joint account that was only for this person, said on `marked`. */
export interface OwnPayment { id: number; day: string; marked: string; cents: number }
/** What is put in every month: from the due day `from` on, `cents`. */
export interface Terms { dueDay: number; amounts: readonly { from: string; cents: number }[] }
export interface PutInFacts {
  payday: number | null; salaryDates?: string[];
  terms: Terms | null;
  since: string; until?: string | null;
  skipped?: readonly string[];
  transfers: readonly Transfer[]; own?: readonly OwnPayment[];
}
export interface PutMonth { due: string; agreedCents: number; inCents: number; missingCents: number; extraCents: number }
export interface PutEntry { day: string; cents: number }
export interface PutIn { months: PutMonth[]; entries: PutEntry[]; open: { id: number; cents: number }[] }

export const putIn = (_f: PutInFacts, _to: string): PutIn => ({ months: [], entries: [], open: [] }); // not built yet
export const countedIn = (_p: PutIn, _payday: number | null, _cycle: Pick<Cycle, 'start' | 'end'>): number => -1; // not built yet
export const likelyTerms = (_put: readonly { day: string; cents: number }[]): Terms | null => ({ dueDay: 0, amounts: [] }); // not built yet

import type { CommitmentRow } from './budget';
import type { Terms, Transfer } from './putIn';

export interface PotPerson { who: string; terms: Terms | null; transfers: readonly Transfer[]; skipped?: readonly string[] }
export interface PotBill { id: number; label: string; day: string; cents: number }
export interface PotFacts {
  today: string; since: string; until?: string | null; from: string;
  balance: { cents: number; day: string } | null;
  bills: readonly PotBill[]; yearly: readonly CommitmentRow[]; incomes: readonly { day: string; cents: number }[]; spent: readonly { day: string; cents: number }[];
  people: readonly PotPerson[];
}
export interface Pot {
  start: string; until: string;
  puts: { who: string; due: string; inCents: number; agreedCents: number | null }[];
  notIn: { who: string; day: string; cents: number }[];
  keptCents: number; perDayCents: number | null; leftCents: number | null; overCents: number | null;
  short: { day: string; cents: number; bill: boolean } | null; rings: boolean;
}

export const pot = (_f: PotFacts): Pot => ({ start: '', until: '', puts: [], notIn: [], keptCents: -1, perDayCents: null, leftCents: null, overCents: null, short: null, rings: false }); // not built yet

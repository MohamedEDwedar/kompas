import type { Db } from '../db';

// Candidates for the To-Confirm queue (prototype/parts/7-js.html CANDIDATES). There is no
// `recurring_candidates` table yet (Phase 2 creates it) — the demo data lives here as a plain array
// rather than in src/data/demo/fixture.ts, since Fixture is typed strictly off the drizzle schema and
// candidates aren't a schema table. Deliberately independent from src/data/schema.ts's `commitments`
// table: the prototype's CANDIDATES array uses its own amounts/cadences for a few of the same
// real-world merchants (e.g. Sportschool € 29,99 here vs € 29,00 as a confirmed commitment, Waterschap
// € 212,00 yearly here vs € 17,67 monthly as a commitment) — a known prototype inconsistency (ruling 0:
// reproduce what each screen shows, not a single reconciled number), same pattern already documented at
// length in fixture.ts (the € 0,70 groceries rounding, the compare totals, etc).
export interface CandidateModel {
  id: number;
  name: string;
  initials: string;
  categoryKey: string;
  categoryLabel: string;
  amountCents: number;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  cadenceLabel: string;
  seenLabel: string;
  sure: boolean;
  day: number;
  seen: { date: string; cents: number }[];
}

// Repo-level (pre-translation) row — buildX composes categoryLabel/cadenceLabel/seenLabel with lang.
export interface CandidateRaw {
  id: number;
  name: string;
  categoryKey: string;
  amountCents: number;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  seenCount: number;
  lastSeenIso: string;
  sure: boolean;
  day: number;
}

// day is inferred from lastSeenIso's day-of-month (the prototype's CANDIDATES array has no explicit due
// day; a recurring bill's day-of-month is reasonably its last-seen day, matching CandidateEdit's own
// worked example — Disney+ "11e" from lastSeen "11 sep").
export const CANDIDATES: CandidateRaw[] = [
  { id: 1, name: 'Disney+', categoryKey: 'abonnementen', amountCents: 899, cadence: 'monthly', seenCount: 3, lastSeenIso: '2026-09-11', sure: true, day: 11 },
  { id: 2, name: 'Odido', categoryKey: 'abonnementen', amountCents: 2700, cadence: 'monthly', seenCount: 7, lastSeenIso: '2026-08-15', sure: true, day: 15 },
  { id: 3, name: 'Gemeente Veghel', categoryKey: 'wonen', amountCents: 9500, cadence: 'quarterly', seenCount: 2, lastSeenIso: '2026-07-01', sure: false, day: 1 },
  { id: 4, name: 'Sportschool BasicFit', categoryKey: 'abonnementen', amountCents: 2999, cadence: 'monthly', seenCount: 6, lastSeenIso: '2026-09-01', sure: true, day: 1 },
  { id: 5, name: 'Waterschap', categoryKey: 'wonen', amountCents: 21200, cadence: 'yearly', seenCount: 1, lastSeenIso: '2026-03-12', sure: false, day: 12 },
];

// ponytail: demo returns the literal array above; Phase 2 replaces this with a real query once
// `recurring_candidates` exists.
export async function listCandidates(_db: Db): Promise<CandidateRaw[]> {
  return CANDIDATES;
}

// Candidates for the To-Confirm queue (prototype/parts/7-js.html CANDIDATES). There is no
// `recurring_candidates` table yet (Phase 2 creates it) — the demo data lives here rather than in
// src/data/demo/fixture.ts, since Fixture is typed strictly off the drizzle schema and candidates aren't
// a schema table (task-5-fix1.md ruling R5). Deliberately independent from src/data/schema.ts's
// `commitments` table: the prototype's CANDIDATES array uses its own amounts/cadences for a few of the
// same real-world merchants (e.g. Sportschool € 29,99 here vs € 29,00 as a confirmed commitment,
// Waterschap € 212,00 yearly here vs € 17,67 monthly as a commitment) — a known prototype inconsistency
// (ruling 0: reproduce what each screen shows, not a single reconciled number), same pattern already
// documented at length in fixture.ts (the € 0,70 groceries rounding, the compare totals, etc).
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
  // Phase 2 (real queue): which table the row lives in, and the income role the detector gave it. Demo
  // rows are all fixed costs without a role.
  kind?: 'commitment' | 'income';
  role?: 'primary-income' | 'vakantiegeld' | '13e-maand' | null;
  month?: number | null;
  dates?: string[];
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

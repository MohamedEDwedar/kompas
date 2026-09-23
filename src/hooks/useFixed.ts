import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listCommitmentDetails, type CommitmentDetailRow } from '@/data/repos/commitments';
import { getSetting } from '@/data/repos/settings';
import { t, tr } from '@/i18n';
import { expectedOn, notSeenPeriods, paidOn } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { cycleFor } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface FixedRow {
  id: number;
  label: string;
  amountCents: number;
  cadenceLabel: string;
  status: { text: string; tone: 'ink-2' | 'tight' };
}

export interface FixedGroup {
  categoryKey: string;
  title: string;
  rows: FixedRow[];
}

export interface FixedModel {
  summary: string;
  groups: FixedGroup[];
}

// The repo's own row shape (task-5-fix1.md ruling R1) — reused as-is by both the hook and the test
// fixture view (src/hooks/__tests__/views.ts), so the two can't quietly diverge again.
export type CommitmentDetail = CommitmentDetailRow;

export interface FixedInput {
  now: Date;
  lang: Lang;
  payday: number;
  commitments: CommitmentDetail[];
}

// PlanFixed's sections, in the prototype's own order (prototype/parts/3-scan-plan.html:113-131) — not
// derivable from category id (10=abonnementen, 11=wonen, 12=verzekeringen would sort abonnementen first).
const GROUP_ORDER = ['wonen', 'verzekeringen', 'abonnementen'];

function cycleMonthsBetween(startA: string, startB: string): number {
  const [ay, am] = startA.split('-').map(Number);
  const [by, bm] = startB.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
}

/**
 * PlanFixed is entirely static markup in the prototype (no renderFixed() JS function) — its per-row
 * status label is reverse engineered:
 * - A monthly commitment's own due day vs "today"'s day-of-month reproduces all 10 visible rows exactly
 *   (dueDay <= today -> betaald <day>, dueDay > today -> verwacht <day>).
 * - The one non-monthly row shown (Gemeente, quarterly) instead reads "N periodes niet gezien" — task-5-fix1.md
 *   ruling R2 requires this come from missed CYCLES, not the candidate's raw detection seen-count (which
 *   is a different number, 2, that only coincidentally matches Gemeente's case): the number of monthly
 *   payday cycles between the cycle containing `lastSeenIso` and the current cycle. For Gemeente
 *   (lastSeen 1 Jul, cycle "24 Jun-23 Jul") against "now" (13 Sep, cycle "24 Aug-23 Sep") that is 2 —
 *   the "24 Jul-23 Aug" and "24 Aug-23 Sep" cycles, neither of which has seen it again.
 * Composer arguments are Dutch-source (formatDay(iso, 'nl')) per the composer contract (task-5-fix1.md
 * ruling R3) — passing an already-localised label double-translates for en/ar.
 */
function commitmentStatus(c: CommitmentDetail, now: Date, payday: number, lang: Lang): FixedRow['status'] {
  if (c.cadence !== 'monthly' && c.lastSeenIso) {
    const lastCycle = cycleFor(payday, isoToLocalDate(c.lastSeenIso));
    const nowCycle = cycleFor(payday, now);
    const missed = Math.max(0, cycleMonthsBetween(lastCycle.start, nowCycle.start));
    return { text: notSeenPeriods(missed, lang), tone: 'tight' };
  }
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(c.dueDay).padStart(2, '0')}`;
  const label = formatDay(iso, 'nl');
  return c.dueDay <= now.getDate() ? { text: paidOn(label, lang), tone: 'ink-2' } : { text: expectedOn(label, lang), tone: 'ink-2' };
}

// Parses a bare 'YYYY-MM-DD' as a local-midnight Date, not `new Date(iso)`'s UTC midnight — avoids a
// timezone shift moving the date a day either way (task-5-fix1.md minor: "date parsing local").
function isoToLocalDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

const CADENCE_ID: Record<CommitmentDetail['cadence'], string> = { monthly: 'maandelijks-2', quarterly: 'per-kwartaal-2', yearly: 'jaarlijks-2' };

export function buildFixed(i: FixedInput): FixedModel {
  // "€ 1.830 per maand · deze periode betaald € 680, nog € 1.150" is literal prototype text — the
  // aggregate paid/due split depends on real transaction matching (src/data/repos/commitments.ts's
  // fixedDueAndPaid), which this per-commitment day-of-month view doesn't have.
  const summary = t('eur-1-830-per-maand-deze-periode-betaald-eur-680', i.lang);

  const visible = i.commitments.filter((c) => c.showInFixed);
  const groups: FixedGroup[] = GROUP_ORDER.flatMap((key) => {
    const rows = visible.filter((c) => c.categoryKey === key);
    if (!rows.length) return [];
    return [{
      categoryKey: key,
      title: tr(rows[0].categoryLabel, i.lang),
      rows: rows.map((c) => ({
        id: c.id,
        label: c.label,
        amountCents: c.amountCents,
        cadenceLabel: t(CADENCE_ID[c.cadence], i.lang),
        status: commitmentStatus(c, i.now, i.payday, i.lang),
      })),
    }];
  });

  return { summary, groups };
}

export function useFixed() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['fixed', demo, state, lang],
    queryFn: async (): Promise<FixedModel> => {
      const db = getDb();
      const [payday, commitments] = await Promise.all([getSetting<number>(db, 'payday'), listCommitmentDetails(db)]);
      return buildFixed({ now, lang, payday: payday ?? 1, commitments });
    },
  });
}

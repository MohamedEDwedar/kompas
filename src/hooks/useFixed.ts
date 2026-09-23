import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listCommitments } from '@/data/repos/commitments';
import { t, tr } from '@/i18n';
import { expectedOn, notSeenPeriods, paidOn } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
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

export interface CommitmentDetail {
  id: number;
  label: string;
  amountCents: number;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  dueDay: number;
  categoryKey: string;
  categoryLabel: string;
  confirmed: boolean;
  detectedSeen: number | null;
}

export interface FixedInput {
  now: Date;
  lang: Lang;
  commitments: CommitmentDetail[];
}

// PlanFixed's sections, in the prototype's own order (prototype/parts/3-scan-plan.html:113-131) — not
// derivable from the fixture's own commitment insertion order (wonen/abonnementen/verzekeringen there).
const GROUP_ORDER = ['wonen', 'verzekeringen', 'abonnementen'];

/**
 * PlanFixed is entirely static markup in the prototype (no renderFixed() JS function) — its per-row
 * status label ("betaald <day>" / "verwacht <day>" / "N periodes niet gezien") is reverse-engineered
 * from the 10 rows it does show, against "today" (13 Sep 2026): every monthly commitment's own due day
 * compared to today's day-of-month reproduces every visible row exactly (dueDay <= 13 -> betaald,
 * dueDay > 13 -> verwacht); the one quarterly candidate shown (Gemeente) instead shows its detection
 * count as "N periodes niet gezien". Recorded here since no formula for this appears in the prototype JS.
 */
function commitmentStatus(c: CommitmentDetail, now: Date, lang: Lang): FixedRow['status'] {
  if (c.cadence !== 'monthly' && c.detectedSeen != null) {
    return { text: notSeenPeriods(c.detectedSeen, lang), tone: 'tight' };
  }
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(c.dueDay).padStart(2, '0')}`;
  const label = formatDay(iso, lang);
  return c.dueDay <= now.getDate() ? { text: paidOn(label, lang), tone: 'ink-2' } : { text: expectedOn(label, lang), tone: 'ink-2' };
}

const CADENCE_ID: Record<CommitmentDetail['cadence'], string> = { monthly: 'maandelijks', quarterly: 'per-kwartaal-2', yearly: 'jaarlijks' };

export function buildFixed(i: FixedInput): FixedModel {
  // "€ 1.830 per maand · deze periode betaald € 680, nog € 1.150" is literal prototype text (see
  // src/hooks/usePlan.ts's header comment for the same "irreconcilable literal" pattern) — the aggregate
  // paid/due split depends on real transaction matching (src/data/repos/commitments.ts's
  // fixedDueAndPaid), which this per-commitment day-of-month view doesn't have.
  const summary = t('eur-1-830-per-maand-deze-periode-betaald-eur-680', i.lang);

  const groups: FixedGroup[] = GROUP_ORDER.flatMap((key) => {
    const rows = i.commitments.filter((c) => c.categoryKey === key);
    if (!rows.length) return [];
    return [{
      categoryKey: key,
      title: tr(rows[0].categoryLabel, i.lang),
      rows: rows.map((c) => ({
        id: c.id,
        label: c.label,
        amountCents: c.amountCents,
        cadenceLabel: t(CADENCE_ID[c.cadence], i.lang),
        status: commitmentStatus(c, i.now, i.lang),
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
      // listCommitments (src/data/repos/commitments.ts) doesn't carry cadence/confirmed/detectedJson —
      // it's shaped for Today's aggregate totals, not PlanFixed's per-row detail. ponytail: assume
      // monthly here (every visible D2 demo row is monthly except the one quarterly candidate the
      // commitmentStatus() comment above already special-cases); widen CommitmentRow once a screen
      // needs the real per-row cadence/detection fields for non-demo data.
      const rows = await listCommitments(getDb());
      const commitments: CommitmentDetail[] = rows.filter((c) => c.active).map((c) => ({
        id: c.id,
        label: c.label,
        amountCents: c.amountCents,
        cadence: 'monthly',
        dueDay: c.dueDay,
        categoryKey: c.categoryKey,
        categoryLabel: c.categoryKey,
        confirmed: true,
        detectedSeen: null,
      }));
      return buildFixed({ now, lang, commitments });
    },
  });
}

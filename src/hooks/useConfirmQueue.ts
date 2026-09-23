import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listCandidates, type CandidateRaw, type CandidateModel } from '@/data/repos/candidates';
import { getHubCounts } from '@/data/repos/plan';
import { t } from '@/i18n';
import { confirmAllHighConfidence, seenTimes } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

// prototype/parts/7-js.html initials(): truncate at the first "·"/"," before splitting on whitespace.
function initialsOf(name: string): string {
  const words = name.replace(/[·,].*$/, '').split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
}

// Lowercase, mid-sentence forms (7-js.html:29-34's CANDIDATES `c` field / candidateCard()'s
// `${c.c} · ${c.seen}` — task-5-fix2.md fix #4), not the capitalised Segmented-button ids.
const CADENCE_ID: Record<CandidateRaw['cadence'], string> = { monthly: 'maandelijks-2', quarterly: 'per-kwartaal-2', yearly: 'jaarlijks-2' };

// Shared with usePlan.ts (the hub's own 3-row preview), same reuse convention as useTransactions.ts's
// mapTxRow shared with useToday.ts.
export function mapCandidate(raw: CandidateRaw, now: Date, lang: Lang): CandidateModel {
  return {
    id: raw.id,
    name: raw.name,
    initials: initialsOf(raw.name),
    categoryKey: raw.categoryKey,
    categoryLabel: t(raw.categoryKey, lang),
    amountCents: raw.amountCents,
    cadence: raw.cadence,
    cadenceLabel: t(CADENCE_ID[raw.cadence], lang),
    // Composer arguments are Dutch-source (task-5-fix1.md ruling R3) — seenTimes itself calls tr().
    seenLabel: seenTimes(raw.seenCount, formatDay(raw.lastSeenIso, 'nl'), lang),
    sure: raw.sure,
    day: raw.day,
    // No per-occurrence history table for candidates yet (Phase 2) — a single "last seen" row is the
    // best the demo data offers for CandidateEdit's SeenList.
    seen: [{ date: raw.lastSeenIso, cents: raw.amountCents }],
  };
}

export interface ConfirmQueueModel {
  title: string;
  filters: { key: 'fixed' | 'income'; label: string; n: number }[];
  confirmAllLabel: string;
  rows: CandidateModel[];
  empty: boolean;
}

export interface ConfirmQueueInput {
  candidates: CandidateRaw[];
  now: Date;
  lang: Lang;
  demo: boolean;
  filterCounts: { fixed: number; income: number };
}

export function buildConfirmQueue(i: ConfirmQueueInput): ConfirmQueueModel {
  const rows = i.candidates.map((c) => mapCandidate(c, i.now, i.lang));
  // "Bevestig alles met hoge zekerheid (9)" is the demo's own literal (task-5-fix2.md ruling W4); outside
  // demo it's composed from the real high-confidence count, empty when there isn't one yet (task-5-
  // fix3.md item 4 — no real candidate-detection table until Phase 2, so this is 0 today).
  const sureCount = i.candidates.filter((c) => c.sure).length;
  const confirmAllLabel = i.demo ? t('bevestig-alles-met-hoge-zekerheid-9', i.lang) : sureCount ? confirmAllHighConfidence(sureCount, i.lang) : '';
  return {
    title: t('te-bevestigen', i.lang),
    filters: [
      { key: 'fixed', label: t('vaste-lasten', i.lang), n: i.filterCounts.fixed },
      { key: 'income', label: t('inkomen', i.lang), n: i.filterCounts.income },
    ],
    confirmAllLabel,
    rows,
    empty: rows.length === 0,
  };
}

export function useConfirmQueue() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['confirmQueue', demo, state, lang],
    queryFn: async (): Promise<ConfirmQueueModel> => {
      const db = getDb();
      const [candidates, filterCounts] = await Promise.all([
        listCandidates(db, demo),
        // ponytail: non-demo candidates has no per-filter breakdown yet (Phase 2's real candidate-
        // detection table) — getHubCounts' "unconfirmed" numbers count active commitments/income sources
        // still needing confirmation, a different thing from detected candidates, so don't borrow them
        // here; the badges must never promise rows the (still-empty) list doesn't have (task-5-fix3.md
        // item 4).
        demo ? getHubCounts(db, true) : Promise.resolve({ fixed: 0, income: 0, senders: 0 }),
      ]);
      return buildConfirmQueue({ candidates, now, lang, demo, filterCounts });
    },
  });
}

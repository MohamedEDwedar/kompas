import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listCandidates, type CandidateRaw, type CandidateModel } from '@/data/repos/candidates';
import { listSenders, type SenderRaw } from '@/data/repos/senders';
import { getHubCounts } from '@/data/repos/plan';
import { t } from '@/i18n';
import { labelIdOf } from '@/i18n/keyIds';
import { confirmAllHighConfidence, seenTimes } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

// prototype/parts/7-js.html initials(): truncate at the first "·"/"," before splitting on whitespace.
function initialsOf(name: string): string {
  const words = name.replace(/[·,].*$/, '').split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
}

// Lowercase, mid-sentence forms (7-js.html:29-34's CANDIDATES `c` field / candidateCard()'s
// `${c.c} · ${c.seen}` — task-5-fix2.md fix #4), not the capitalised Segmented-button ids.
const CADENCE_ID: Record<CandidateRaw['cadence'], string> = { monthly: 'monthly-2', quarterly: 'quarterly-2', yearly: 'yearly-2' };

// Shared with usePlan.ts (the hub's own 3-row preview), same reuse convention as useTransactions.ts's
// mapTxRow shared with useToday.ts.
export function mapCandidate(raw: CandidateRaw, now: Date, lang: Lang): CandidateModel {
  return {
    id: raw.id,
    name: raw.name,
    initials: initialsOf(raw.name),
    categoryKey: raw.categoryKey,
    categoryLabel: t(labelIdOf(raw.categoryKey), lang),
    amountCents: raw.amountCents,
    cadence: raw.cadence,
    cadenceLabel: t(CADENCE_ID[raw.cadence], lang),
    // Composer arguments are Dutch-source (task-5-fix1.md ruling R3) — seenTimes itself calls tr().
    seenLabel: seenTimes(raw.seenCount, formatDay(raw.lastSeenIso, 'en'), lang),
    sure: raw.sure,
    day: raw.day,
    // The detector's own dates (real rows); the demo's candidates only know their last one.
    seen: (raw.dates?.length ? raw.dates : [raw.lastSeenIso]).map((date) => ({ date, cents: raw.amountCents })),
    kind: raw.kind ?? 'commitment',
    key: `${raw.kind ?? 'commitment'}:${raw.id}`,
  };
}

// Repo-level (pre-translation) row for a proposed mail sender — mirrors CandidateModel's own split
// (raw+builder), but SenderCard.tsx translates `meta` itself via `tr()` (same as ConfirmCard's `name`),
// so it stays the literal Dutch source rather than being pre-translated here.
export interface SenderModel {
  id: number;
  name: string;
  avatarKey: string;
  initials: string;
  meta: string;
  ordersRead: number;
}

function mapSender(raw: SenderRaw): SenderModel {
  return { id: raw.id, name: raw.name, avatarKey: raw.avatarKey, initials: raw.initials, meta: raw.meta, ordersRead: raw.ordersRead };
}

export interface ConfirmQueueModel {
  filters: { key: 'fixed' | 'income'; label: string; n: number }[];
  confirmAllLabel: string;
  rows: CandidateModel[];
  empty: boolean;
  // Task 6 (Plan/PlanConfirm's `?filter=mail` view) — senders.length doubles as the "afzenders" count
  // (fixture.ts's HUB_COUNTS.senders is hand-authored to match, same as the 5-row candidates fixture
  // matching the 12/2 fixed/income counts it illustrates rather than sums to).
  senders: SenderModel[];
}

export interface ConfirmQueueInput {
  candidates: CandidateRaw[];
  senders: SenderRaw[];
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
  const confirmAllLabel = i.demo ? t('confirm-all-with-high-confidence-9', i.lang) : sureCount ? confirmAllHighConfidence(sureCount, i.lang) : '';
  return {
    filters: [
      { key: 'fixed', label: t('fixed-costs', i.lang), n: i.filterCounts.fixed },
      { key: 'income', label: t('income', i.lang), n: i.filterCounts.income },
    ],
    confirmAllLabel,
    rows,
    empty: rows.length === 0,
    senders: i.senders.map(mapSender),
  };
}

export function useConfirmQueue() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.confirmQueue, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<ConfirmQueueModel> => {
      const db = getDb();
      const [candidates, senders, filterCounts] = await Promise.all([
        listCandidates(db, demo),
        listSenders(db, demo),
        demo ? getHubCounts(db, true) : null,
      ]);
      // Outside demo the chips count the queue itself (Phase 2), so they never promise rows it lacks.
      const counts = filterCounts ?? { fixed: candidates.filter((c) => (c.kind ?? 'commitment') === 'commitment').length, income: candidates.filter((c) => c.kind === 'income').length };
      return buildConfirmQueue({ candidates, senders, now, lang, demo, filterCounts: counts });
    },
  });
}

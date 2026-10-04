import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listContracts, listContractSuggestions, type ContractRow, type ContractSuggestion } from '@/data/repos/contracts';
import { listAlertsOfKinds } from '@/data/repos/alerts';
import { t, trStored } from '@/i18n';
import { labelIdOf } from '@/i18n/keyIds';
import { addContractFor, contractEnded, contractEndsNotice, contractMonthly, contractNotice, contractsSummary, contractSwitch, endsOn, perMonth, perMonthNote } from '@/i18n/compose';
import { contractStatus, healthInsuranceEnd, switchWindow } from '@/engine/contracts';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import type { ContractEditRow } from '@/components/sheets/ContractEdit';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface ContractModel {
  id: number;
  label: string;
  // Raw `contracts.kind` (task-9-brief.md Step 3, missing-field ruling): PlanContracts' row Tile
  // (icon + category colour) is picked from this, not from `kindLabel`, which is already translated
  // prose and unsuitable as a lookup key.
  kind: string;
  kindLabel: string;
  amountCents: number | null;
  endingChip: string | null;
  meta: string;
  // Outside demo: what Sheet/ContractEdit edits (Phase 6a Task 10).
  edit?: ContractEditRow;
}

// Plan → Contracts → Suggested: a fixed cost that looks like a contract; Add opens Sheet/ContractEdit with `prefill`.
export interface SuggestionModel {
  key: string; // the payee's merchant key ("Not a contract" hides it by this)
  question: string;
  meta: string;
  prefill: { kind: string; provider: string; commitmentId: number | null };
}

export interface ContractsModel {
  meta: string;
  contracts: ContractModel[];
  suggestions: SuggestionModel[];
}

export interface ContractsInput {
  now: Date;
  lang: Lang;
  demo: boolean;
  contracts: ContractRow[];
  alerts: { kind: string; payloadJson: string }[];
  suggestions?: ContractSuggestion[];
}

/**
 * Which contract to flag "loopt binnenkort af" (prototype/parts/4b-extra-screens.html:244's chip is only
 * on Energie · Eneco, even though Zorgverzekering · CZ's own end date is chronologically nearer — the
 * fixture's `alerts` table carries a `contract_ending` alert naming the one to flag, so that's the signal
 * used here rather than a soonest-end-date/notice-window formula (neither reproduces the prototype).
 * Returns a real contract id (`contracts.id`), not an array position — shared with usePlan.ts's own
 * hub-row contract lookup so both look the same contract up the same way.
 */
export function contractIdFromAlerts(alerts: ContractsInput['alerts']): number | undefined {
  const ending = alerts.find((a) => a.kind === 'contract_ending');
  if (!ending) return undefined;
  return (JSON.parse(ending.payloadJson) as { contractId?: number }).contractId;
}

export function buildContracts(i: ContractsInput): ContractsModel {
  const contracts = i.demo ? i.contracts.map((c) => demoContract(c, i)) : i.contracts.map((c) => realContract(c, i));
  const endingCount = contracts.filter((c) => c.endingChip).length;
  // The demo shows the prototype's two (fictional) suggestions.
  const suggestions = i.demo ? DEMO_SUGGESTIONS : i.suggestions ?? [];
  return {
    meta: contractsSummary(contracts.length, endingCount, i.lang),
    contracts,
    suggestions: suggestions.map((s) => ({
      key: s.merchantKey,
      question: addContractFor(s.provider, i.lang),
      meta: `${t(labelIdOf(s.kind), i.lang)} · ${perMonth(formatCents(s.amountCents, { lang: i.lang, whole: true }), i.lang)}`,
      prefill: { kind: s.kind, provider: s.provider, commitmentId: i.demo ? null : s.commitmentId },
    })),
  };
}
const DEMO_SUGGESTIONS: ContractSuggestion[] = [
  { commitmentId: 0, merchantKey: 'demo-unive', kind: 'verzekering', provider: 'Univé', amountCents: 2300 },
  { commitmentId: 0, merchantKey: 'demo-lebara', kind: 'telefoon', provider: 'Lebara', amountCents: 1200 }, // not a category key
];

function demoContract(c: ContractRow, i: ContractsInput): ContractModel {
  const endingContractId = contractIdFromAlerts(i.alerts);
  return {
    id: c.id,
    // Row label is the contract's own compound name (e.g. "Mobiel · Odido"), translated as a whole —
    // it's already a literal dictionary id (task-5-fix1.md ruling R4), not derived from `kind`.
    label: trStored(c.label, i.lang),
    kind: c.kind,
    kindLabel: t(labelIdOf(c.kind), i.lang),
    amountCents: c.amountCents,
    // The Contracts screen's own chip carries no kind prefix (ruling R3); dayLabel is Dutch-source.
    endingChip: c.id === endingContractId && c.endDate ? endsOn(formatDay(c.endDate, 'en'), i.lang) : null,
    meta: c.amountCents != null && c.notes ? perMonthNote(formatCents(c.amountCents, { lang: i.lang, whole: true }), c.notes, i.lang) : '',
  };
}

// Phase 6a Task 10 (F24): a stored contract's row. Health insurance without an end date runs to 31 Dec
// (§15.10) and shows its switch window; a contract without an end date is monthly; the "loopt af" chip
// appears from 60 days before the notice deadline, and the second line then only needs the notice.
function realContract(c: ContractRow, i: ContractsInput): ContractModel {
  const amount = c.amountCents != null ? formatCents(c.amountCents, { lang: i.lang, whole: true }) : null;
  const endDate = c.endDate ?? (c.kind === 'zorg' ? healthInsuranceEnd(i.now) : null);
  const status = contractStatus({ endDate, noticeDays: c.noticeDays }, i.now);
  const day = (iso: string) => formatDay(iso, 'en');
  const window = switchWindow(c.kind, i.now);
  const meta = window && !c.endDate ? contractSwitch(amount, day(window.from), day(window.to), i.lang)
    : !endDate ? contractMonthly(amount, i.lang)
    : status === 'ended' ? contractEnded(amount, day(endDate), i.lang)
    : status === 'expiring' && c.noticeDays > 0 ? contractNotice(amount, c.noticeDays, i.lang)
    : contractEndsNotice(amount, day(endDate), c.noticeDays, i.lang);
  return {
    id: c.id,
    label: `${t(labelIdOf(c.kind), i.lang)} · ${c.provider}`,
    kind: c.kind,
    kindLabel: t(labelIdOf(c.kind), i.lang),
    amountCents: c.amountCents,
    endingChip: status === 'expiring' && endDate ? endsOn(day(endDate), i.lang) : null,
    meta,
    edit: { id: c.id, kind: c.kind, provider: c.provider, commitmentId: c.commitmentId, endDate: c.endDate, noticeDays: c.noticeDays },
  };
}

export function useContracts() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.contracts, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<ContractsModel> => {
      const db = getDb();
      // Performance A: the contract alerts only (it read every alert there is).
      const [contracts, alerts, suggestions] = await Promise.all([listContracts(db), listAlertsOfKinds(db, ['contract_ending']), demo ? [] : listContractSuggestions(db)]);
      return buildContracts({ now, lang, demo, contracts, alerts, suggestions });
    },
  });
}

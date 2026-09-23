import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listContracts, type ContractRow } from '@/data/repos/contracts';
import { listAlerts } from '@/data/repos/alerts';
import { t, tr } from '@/i18n';
import { contractsSummary, endsOn, perMonthNote } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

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
}

export interface ContractsModel {
  meta: string;
  contracts: ContractModel[];
}

export interface ContractsInput {
  now: Date;
  lang: Lang;
  contracts: ContractRow[];
  alerts: { kind: string; payloadJson: string }[];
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
  const endingContractId = contractIdFromAlerts(i.alerts);
  const contracts: ContractModel[] = i.contracts.map((c) => ({
    id: c.id,
    // Row label is the contract's own compound name (e.g. "Mobiel · Odido"), translated as a whole —
    // it's already a literal dictionary id (task-5-fix1.md ruling R4), not derived from `kind`.
    label: tr(c.label, i.lang),
    kind: c.kind,
    kindLabel: t(c.kind, i.lang),
    amountCents: c.amountCents,
    // The Contracts screen's own chip carries no kind prefix (ruling R3); dayLabel is Dutch-source.
    endingChip: c.id === endingContractId && c.endDate ? endsOn(formatDay(c.endDate, 'nl'), i.lang) : null,
    meta: c.amountCents != null && c.notes ? perMonthNote(formatCents(c.amountCents, { whole: true }), c.notes, i.lang) : '',
  }));
  const endingCount = contracts.filter((c) => c.endingChip).length;
  return { meta: contractsSummary(contracts.length, endingCount, i.lang), contracts };
}

export function useContracts() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['contracts', demo, state, lang],
    queryFn: async (): Promise<ContractsModel> => {
      const db = getDb();
      const [contracts, alerts] = await Promise.all([listContracts(db), listAlerts(db)]);
      return buildContracts({ now, lang, contracts, alerts });
    },
  });
}

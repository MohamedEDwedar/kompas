import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listContracts, type ContractRow } from '@/data/repos/contracts';
import { listAlerts } from '@/data/repos/alerts';
import { t } from '@/i18n';
import { contractEndingShort, contractsSummary } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface ContractModel {
  id: number;
  label: string;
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
 * Shared with usePlan.ts's own hub-row contract lookup.
 */
export function contractIndexFromAlerts(alerts: ContractsInput['alerts']): number | undefined {
  const ending = alerts.find((a) => a.kind === 'contract_ending');
  if (!ending) return undefined;
  return (JSON.parse(ending.payloadJson) as { contractId?: number }).contractId;
}

export function buildContracts(i: ContractsInput): ContractsModel {
  const endingContractId = contractIndexFromAlerts(i.alerts);
  const contracts: ContractModel[] = i.contracts.map((c, idx) => ({
    id: c.id,
    label: c.label,
    kindLabel: t(c.kind, i.lang),
    amountCents: c.amountCents,
    endingChip: endingContractId === idx + 1 && c.endDate ? contractEndingShort(t(c.kind, i.lang), formatDay(c.endDate, i.lang), i.lang) : null,
    meta: c.notes ?? '',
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

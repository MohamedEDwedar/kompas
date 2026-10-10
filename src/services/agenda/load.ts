import type { Db } from '@/data/db';
import { activeCommitmentContracts, agendaPastCount, agendaTasks, yearlyCostRows } from '@/data/repos/agenda';
import { currentCycle, loadCycleInputs } from '@/data/repos/engineInputs';
import { loadInstalmentFacts } from '@/data/repos/liabilities';
import { HORIZON_DAYS, PAST_VISIBLE_DAYS, type AgendaPayment, type AgendaTask } from '@/engine/agenda';
import { commitmentPayments, liabilityPayments, yearlyPayments } from '@/engine/agendaPayments';
import { addDays, amsterdamDay } from '@/lib/dateMath';

/**
 * Everything the Agenda is built from, for `now`: the tasks, the payments of the next HORIZON_DAYS and how many items Past lists. The
 * fixed costs are the cycle engine's own inputs, so a shared one shows your share and one already paid this period is left out.
 */
export async function loadAgenda(db: Db, now: Date): Promise<{ today: string; tasks: AgendaTask[]; payments: AgendaPayment[]; pastCount: number }> {
  const today = amsterdamDay(now);
  const to = addDays(today, HORIZON_DAYS);
  const { cycle } = await currentCycle(db, now);
  const [tasks, pastCount, inputs, contracts, facts, yearly] = await Promise.all([
    agendaTasks(db, addDays(today, -PAST_VISIBLE_DAYS)),
    agendaPastCount(db, today),
    loadCycleInputs(db, cycle),
    activeCommitmentContracts(db),
    loadInstalmentFacts(db),
    yearlyCostRows(db),
  ]);
  const payments = [
    ...commitmentPayments({ commitments: inputs.commitments, contracts, paidIds: new Set(inputs.paidCommitmentIds), cycle, today, to }),
    ...liabilityPayments(facts, today, to),
    ...yearlyPayments(yearly, today, to),
  ];
  return { today, tasks, payments, pastCount };
}

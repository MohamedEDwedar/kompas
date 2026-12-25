import type { Db } from '@/data/db';
import { agendaPastCount, agendaTasks, type StoredTask } from '@/data/repos/agenda';
import { loadPayments } from '@/data/repos/payments';
import { HORIZON_DAYS, PAST_VISIBLE_DAYS, type AgendaPayment } from '@/engine/agenda';
import { addDays, amsterdamDay } from '@/lib/dateMath';

/** Everything the Agenda is built from, for `now`: the tasks, the payments of the next HORIZON_DAYS (loadPayments, as Plan, Due) and how many items Past lists. */
export async function loadAgenda(db: Db, now: Date): Promise<{ today: string; tasks: StoredTask[]; payments: AgendaPayment[]; pastCount: number }> {
  const today = amsterdamDay(now);
  const [tasks, pastCount, { payments }] = await Promise.all([
    agendaTasks(db, addDays(today, -PAST_VISIBLE_DAYS)),
    agendaPastCount(db, today),
    loadPayments(db, now, HORIZON_DAYS),
  ]);
  return { today, tasks, payments, pastCount };
}

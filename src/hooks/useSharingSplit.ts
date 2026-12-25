import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { DEMO_ASKED } from '@/data/demo/household';
import { paymentsInPlan, type PlannedPayment } from '@/data/repos/settleRows';
import { recordSettlement } from '@/data/repos/split';
import { t } from '@/i18n';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { loadBalance, rowsAfter, type BalanceView, type Proposal } from '@/sharing/settle';
import { keepInPlan, notASettlement, settleByHand, settlesUp, undoSettlement, type ByHand } from '@/sharing/settleUp';
import { invalidate, qk } from './queryKeys';
import { useBalance } from './useBalance';
import { balanceText } from './useBalanceLine';

// Screen/SharingSplit: who owes whom, the questions about money that came in, the period's shared costs and your share, what others paid and the settle-ups.
// The figures are computed on read (src/sharing/settle.ts); every answer goes through sharing/settleUp.ts, and the message after it is what the balance is then.


/** The payments between members that are in the plan and wait for an answer. */
function usePlannedPayments() {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.sharingSplit, 'planned', demo, state],
    queryFn: async (): Promise<PlannedPayment[]> => (demo ? (state === 'inplan' ? [DEMO_ASKED] : []) : paymentsInPlan(getDb())),
  });
}

/** A transfer written down by hand (Sheet/ShareSettle), with what to say. `again`: the balance moved while the sheet was open, nothing was recorded and it is said what is owed now. */
export function useSettleByHand(): (s: ByHand) => Promise<{ said: string; again?: boolean }> {
  const client = useQueryClient();
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const write = useMutation({
    mutationFn: async (s: ByHand) => {
      if (demo) return { said: t('transfer-recorded', lang) };
      const db = getDb(), now = getClock()();
      const done = await settleByHand(db, s, now);
      if (done === 'changed') return { said: balanceText(await loadBalance(db, now), lang), again: true };
      return { said: t(done === 'already' ? 'this-payment-is-recorded-already' : 'transfer-recorded', lang) };
    },
    onSuccess: () => (demo ? undefined : invalidate(client, 'settleUp')),
  });
  return write.mutateAsync;
}

export function useSharingSplit() {
  const client = useQueryClient();
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const showToast = useOverlay((s) => s.showToast);
  const { data: view, isPending } = useBalance();
  const { data: planned, isPending: plannedPending } = usePlannedPayments();
  const busy = useRef(false); // set at once: a second tap comes before the next render

  /** One answer at a time. `run` gives the message, or nothing: then it is what the balance is now. `demoRows`: what the demo says instead. */
  async function answer(run: (db: Db, now: Date) => Promise<string | void>, demoRows: () => { rows: BalanceView['rows'] } | string) {
    if (busy.current || !view) return;
    if (demo) { const d = demoRows(); return showToast(typeof d === 'string' ? d : balanceText(d, lang)); }
    busy.current = true;
    try {
      const db = getDb(), now = getClock()();
      const said = await run(db, now);
      await invalidate(client, 'settleUp');
      showToast(said ?? balanceText(await loadBalance(db, now), lang));
    } catch (e) {
      log.warn('share: answer failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    } finally { busy.current = false; }
  }
  const after = (memberId: string, cents: number) => ({ rows: rowsAfter(view!, memberId, cents) });

  return {
    loading: isPending || plannedPending,
    view: view ?? null,
    planned: planned ?? [],
    /** "Yes, from Sara": the payment is recorded as it came in. Recorded by the app or a sync in the meantime: nothing is, and it says so. */
    itIs: (p: Proposal, memberId: string) => void answer(
      async (db, now) => ((await recordSettlement(db, { fromId: memberId, toId: view!.me, amountCents: p.amountCents, day: p.day, transactionId: p.transactionId }, now)) == null ? t('this-payment-is-recorded-already', lang) : undefined),
      () => after(memberId, p.amountCents),
    ),
    /** "Not from Sara" to a question: it is never offered again. */
    itIsNot: (p: Proposal) => void answer(async (db) => { await notASettlement(db, p.transactionId); }, () => view!),
    /** "Not from Sara" on a settle-up that this phone recorded. */
    takeBack: (s: BalanceView['settled'][number]) => void answer(async (db, now) => { if (s.shareId) await undoSettlement(db, s.shareId, now); }, () => after(s.fromId, -s.amountCents)),
    /** "It settles up": out of the plan. */
    outOfPlan: (p: PlannedPayment) => void answer(async (db, now) => { await settlesUp(db, p, now); return t('it-is-out-of-your-plan', lang); }, () => t('it-is-out-of-your-plan', lang)),
    keep: (p: PlannedPayment) => void answer(async (db) => { await keepInPlan(db, p); return t('saved', lang); }, () => t('saved', lang)),
  };
}

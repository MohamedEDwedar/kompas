import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { recordSettlement } from '@/data/repos/split';
import { getClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { loadBalance, type BalanceView } from '@/sharing/settle';
import { invalidate, qk } from './queryKeys';

// Screen/SharingSplit: who owes whom, the period's shared costs and your share, the shared fixed costs, what others paid and the settle-ups.
// The figures are computed on read (src/sharing/settle.ts); this hook only reads and records a settle-up.

/** The prototype's Mohamed and Sara (Screen/SharingSplit): Sara owes 86,40; `owe` flips it to "You owe Sara". */
function demoView(state: string | null): BalanceView {
  const owe = state === 'owe', empty = state === 'empty', group = state === 'group', proposal = state === 'proposal';
  const sara = { id: 'sara', name: 'Sara', color: 'vers', removedAt: null, splitIncomeCents: 263100 };
  const me = { id: 'me', name: 'Mohamed', color: 'brand', removedAt: null, splitIncomeCents: 285000 };
  const purchase = (shareId: string, label: string, day: string, amountCents: number, mine: number, at: string) => ({
    kind: 'purchase' as const, shareId, label, payerId: 'sara', amountCents, shares: { me: mine, sara: amountCents - mine }, day, at,
  });
  const entries = empty ? [] : [purchase('p1', 'Albert Heijn', '2026-09-12', 6742, 3371, '2026-09-12T10:40:00.000Z'), purchase('p2', 'Kruidvat', '2026-09-07', 1847, 924, '2026-09-07T15:05:00.000Z')];
  const cas = { id: 'cas', name: 'Cas', color: CATEGORY_KEY.savings, removedAt: null, splitIncomeCents: null };
  return {
    me: 'me', members: group ? [me, sara, cas] : [me, sara],
    rows: group ? [{ memberId: 'sara', name: 'Sara', cents: 8640 }, { memberId: 'cas', name: 'Cas', cents: -5640 }] : [{ memberId: 'sara', name: 'Sara', cents: owe ? -8640 : 8640 }],
    balanceCents: group ? 3000 : owe ? -8640 : 8640, netted: group,
    yourShareCents: 66820, periodTotalCents: 128455, period: { start: '2026-08-24', end: '2026-09-23' }, entries,
    fixed: empty ? [] : [
      { commitmentId: 1, shareId: 'f1', label: 'Rent', categoryKey: CATEGORY_KEY.housing, payerId: 'me', fullCents: 99000, yourShareCents: 49500, ratio: '50 / 50' },
      { commitmentId: 2, shareId: 'f2', label: 'Energy', categoryKey: CATEGORY_KEY.insurance, payerId: 'me', fullCents: 11800, yourShareCents: 5900, ratio: '50 / 50' },
      { commitmentId: 3, shareId: 'f3', label: 'Internet & TV', categoryKey: CATEGORY_KEY.subscriptions, payerId: 'me', fullCents: 5495, yourShareCents: 2857, ratio: '52 / 48' },
    ],
    settled: empty ? [] : [{ fromId: 'me', toId: 'sara', amountCents: 4500, day: '2026-09-02', transactionId: 1, name: 'Sara', outgoing: true }],
    sinceDay: empty ? null : '2026-09-01', purchaseCount: 3, canSettle: !owe, proposals: proposal ? [{ memberId: 'sara', amountCents: 8640, day: '2026-09-03', transactionId: 1 }] : [],
  };
}

/** The balance read: `view` null without a household, undefined while loading. */
export function useBalance() {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.sharingSplit, demo, state],
    queryFn: async (): Promise<BalanceView | null> => (demo ? demoView(state) : loadBalance(getDb(), getClock()())),
  });
}

export function useSharingSplit() {
  const client = useQueryClient();
  const demo = useSession((s) => s.demo);
  const { data: view, isPending } = useBalance();
  const record = useMutation({
    mutationFn: async ({ memberId, amountCents, day, transactionId }: { memberId: string; amountCents: number; day: string; transactionId?: number }) => {
      // With the credit the owner picked, one step: when the app recorded that payment while the sheet was open, it is recorded, and not a second time.
      await recordSettlement(getDb(), { fromId: memberId, toId: view!.me, amountCents, day, transactionId }, getClock()());
    },
    onSuccess: () => invalidate(client, 'settleUp'),
  });
  return {
    loading: isPending,
    view: view ?? null,
    me: view?.me ?? '',
    balanceCents: view?.balanceCents ?? 0,
    rows: view?.rows ?? [],
    yourShareCents: view?.yourShareCents ?? 0,
    entries: view?.entries ?? [],
    settled: view?.settled ?? [],
    /** Absent on the debtor's side: only the member who received the money records it. */
    settle: view?.canSettle && !demo ? (memberId: string, amountCents: number, day: string, transactionId?: number) => record.mutateAsync({ memberId, amountCents, day, transactionId }) : undefined,
  };
}

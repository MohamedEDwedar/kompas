import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { and, eq, isNull } from 'drizzle-orm';
import { getDb, type Db } from '@/data/db';
import { purchases, shareMembers, shareSplits } from '@/data/schema';
import type { SplitPurchase } from '@/components/sheets/ShareSplit';
import { getHousehold, randomHex } from '@/sharing/repo';
import { recordSettlement } from '@/data/repos/split';
import { getClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { loadBalance, type BalanceView } from '@/sharing/settle';
import { invalidate, qk } from './queryKeys';

// Screen/SharingSplit: who owes whom, the period's shared costs and your share, the shared fixed costs, what others paid and the settle-ups.
// The figures are computed on read (src/sharing/settle.ts); this hook only reads and records a settle-up.

/** The prototype's Mohamed and Sara (Screen/SharingSplit): Sara owes 86,40; `owe` flips it to "You owe Sara". */
function demoView(owe: boolean, empty: boolean): BalanceView {
  const sara = { id: 'sara', name: 'Sara', color: 'vers', removedAt: null, splitIncomeCents: 263100 };
  const me = { id: 'me', name: 'Mohamed', color: 'brand', removedAt: null, splitIncomeCents: 285000 };
  const purchase = (shareId: string, label: string, day: string, amountCents: number, mine: number, at: string) => ({
    kind: 'purchase' as const, shareId, label, payerId: 'sara', amountCents, shares: { me: mine, sara: amountCents - mine }, day, at,
  });
  const entries = empty ? [] : [purchase('p1', 'Albert Heijn', '2026-09-12', 6742, 3371, '2026-09-12T10:40:00.000Z'), purchase('p2', 'Kruidvat', '2026-09-07', 1847, 924, '2026-09-07T15:05:00.000Z')];
  return {
    me: 'me', members: [me, sara], rows: [{ memberId: 'sara', name: 'Sara', cents: owe ? -8640 : 8640 }], balanceCents: owe ? -8640 : 8640, netted: false,
    yourShareCents: 66820, periodTotalCents: 128455, period: { start: '2026-08-24', end: '2026-09-23' }, entries,
    fixed: empty ? [] : [
      { commitmentId: 1, shareId: 'f1', label: 'Rent', categoryKey: 'wonen', payerId: 'me', fullCents: 99000, yourShareCents: 49500, ratio: '50 / 50' },
      { commitmentId: 2, shareId: 'f2', label: 'Energy', categoryKey: 'verzekeringen', payerId: 'me', fullCents: 11800, yourShareCents: 5900, ratio: '50 / 50' },
      { commitmentId: 3, shareId: 'f3', label: 'Internet & TV', categoryKey: 'abonnementen', payerId: 'me', fullCents: 5495, yourShareCents: 2857, ratio: '52 / 48' },
    ],
    settled: empty ? [] : [{ fromId: 'me', toId: 'sara', amountCents: 4500, day: '2026-09-02', transactionId: 1, name: 'Sara', outgoing: true }],
    sinceDay: '2026-09-01', purchaseCount: 3, canSettle: !owe, proposals: [],
  };
}

/** The balance read: `view` null without a household, undefined while loading. */
export function useBalance() {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.sharingSplit, demo, state],
    queryFn: async (): Promise<BalanceView | null> => (demo ? demoView(state === 'owe', state === 'empty') : loadBalance(getDb(), getClock()())),
  });
}

export function useSharingSplit() {
  const client = useQueryClient();
  const demo = useSession((s) => s.demo);
  const { data: view, isPending } = useBalance();
  const record = useMutation({
    mutationFn: ({ memberId, amountCents, day }: { memberId: string; amountCents: number; day: string }) =>
      recordSettlement(getDb(), { fromId: memberId, toId: view!.me, amountCents, day }, getClock()()),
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
    settle: view?.canSettle && !demo ? (memberId: string, amountCents: number, day: string) => record.mutateAsync({ memberId, amountCents, day }).then(() => undefined) : undefined,
  };
}

// Screen/TransactionDetail-Household and -Split: a purchase you paid can be split with the household; once split it shows the split and what each member owes.
export interface TxSplit {
  purchase: SplitPurchase;
  split: { ratio: string; yourShareCents: number; owes: { name: string; cents: number }[] } | null;
}
const DEMO_TX_SPLIT = (state: string | null): TxSplit => ({
  purchase: { attachedId: 0, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12', purchaseShareId: '0'.repeat(32) },
  split: state === 'split' ? { ratio: '50 / 50', yourShareCents: 3371, owes: [{ name: 'Sara', cents: 3371 }] } : null,
});

/** The purchase behind a bank debit, when this phone has a household to split it with: null otherwise (one select without a household or purchase). */
export async function loadTxSplit(db: Db, transactionId: number): Promise<TxSplit | null> {
  const p = (await db.select().from(purchases).where(and(eq(purchases.origin, 'own'), eq(purchases.transactionId, transactionId))).limit(1))[0];
  if (!p || p.private === 1) return null;
  const h = await getHousehold(db);
  if (!h) return null;
  const members = await db.select().from(shareMembers).where(isNull(shareMembers.removedAt)).orderBy(shareMembers.joinedAt);
  if (members.length < 2) return null;
  const row = (await db.select().from(shareSplits).where(and(eq(shareSplits.kind, 'purchase'), eq(shareSplits.attachedId, p.id))).limit(1))[0];
  const shares = row?.sharesJson ? (JSON.parse(row.sharesJson) as Record<string, number>) : null;
  const percents = row?.percentsJson ? (JSON.parse(row.percentsJson) as Record<string, number>) : undefined;
  const purchase: SplitPurchase = {
    attachedId: p.id, label: p.merchant, amountCents: p.totalCents, day: p.purchasedAt.slice(0, 10),
    purchaseShareId: row?.purchaseShareId ?? p.shareId ?? randomHex(16), ...(row && { current: { mode: row.mode, percents } }),
  };
  if (!row || !shares) return { purchase, split: null };
  const order = [h.myMemberId, ...members.map((m) => m.id).filter((id) => id !== h.myMemberId)];
  const total = row.amountCents || 1;
  return {
    purchase,
    split: {
      ratio: order.map((id) => Math.round((100 * (shares[id] ?? 0)) / total)).join(' / '), yourShareCents: shares[h.myMemberId] ?? 0,
      owes: members.filter((m) => m.id !== h.myMemberId).map((m) => ({ name: m.name, cents: shares[m.id] ?? 0 })),
    },
  };
}

export function useTxSplit(transactionId: number | undefined, debit: boolean) {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.transaction, 'split', demo, state, transactionId],
    enabled: transactionId != null && debit,
    queryFn: async (): Promise<TxSplit | null> => (demo ? (state === 'household' || state === 'split' ? DEMO_TX_SPLIT(state) : null) : loadTxSplit(getDb(), transactionId!)),
  });
}

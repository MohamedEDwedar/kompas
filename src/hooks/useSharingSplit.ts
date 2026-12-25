import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { eq, isNull } from 'drizzle-orm';
import { getDb, type Db } from '@/data/db';
import { purchases, shareMembers, transactions } from '@/data/schema';
import { payeeLabel } from '@/sharing/adapters/split';
import type { SplitPurchase } from '@/components/sheets/ShareSplit';
import { getHousehold, randomHex } from '@/sharing/repo';
import { ratioOf } from '@/sharing/yourShare';
import { getPurchaseByTransaction } from '@/data/repos/purchases';
import { loadPurchaseSplit, recordSettlement } from '@/data/repos/split';
import { getClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { useSession } from '@/state/session';
import { loadBalance, type BalanceView } from '@/sharing/settle';
import { linkSettlement } from '@/sharing/settleUp';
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
      const db = getDb();
      const id = await recordSettlement(db, { fromId: memberId, toId: view!.me, amountCents, day }, getClock()());
      if (transactionId != null) await linkSettlement(db, id, transactionId); // the credit the owner picked: linked now, not left to the matcher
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

// Screen/TransactionDetail-Household and -Split: a purchase you paid can be split with the household; once split it shows the split and what each member owes.
export interface TxSplit {
  purchase: SplitPurchase;
  split: { ratio: string; yourShareCents: number; owes: { name: string; cents: number }[] } | null;
}
const DEMO_TX_SPLIT = (state: string | null): TxSplit => ({
  purchase: { attachedId: 0, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12', purchaseShareId: '0'.repeat(32) },
  split: state === 'split' ? { ratio: '50 / 50', yourShareCents: 3371, owes: [{ name: 'Sara', cents: 3371 }] } : null,
});

/**
 * A bank debit this phone can split with the household: its own purchase (made on Save when there is none, see ensurePurchaseForTransaction), null for a
 * credit, a private purchase, a phone without a household or with nobody to share with.
 */
/** A purchase's day: its date, or the Amsterdam day of an instant. */
const dayOf = (v: string): string => (v.length > 10 ? amsterdamDay(new Date(v)) : v);

export async function loadTxSplit(db: Db, transactionId: number): Promise<TxSplit | null> {
  const t = (await db.select({ day: transactions.bookingDate, cents: transactions.amountCents, name: transactions.displayName, key: transactions.merchantKey }).from(transactions).where(eq(transactions.id, transactionId)))[0];
  if (!t || t.cents >= 0) return null;
  const anchor = await getPurchaseByTransaction(db, transactionId); // its own, or that of the receipt it is linked to: one payment, one split
  const p = anchor && (await db.select().from(purchases).where(eq(purchases.id, anchor.id)))[0];
  if (p?.private === 1) return null;
  const h = await getHousehold(db);
  if (!h) return null;
  const members = await db.select().from(shareMembers).where(isNull(shareMembers.removedAt)).orderBy(shareMembers.joinedAt);
  if (members.length < 2) return null;
  const s = p ? await loadPurchaseSplit(db, p.id) : null;
  const shared = s && s.othersCents > 0 ? s : null; // one that was shared and is no longer is offered like any other
  const purchase: SplitPurchase = {
    attachedId: p?.id ?? 0, label: payeeLabel(p?.merchant ?? t.name, t.key), amountCents: s?.amountCents ?? p?.totalCents ?? -t.cents, day: dayOf(p?.purchasedAt ?? t.day),
    purchaseShareId: s?.base.purchaseShareId ?? p?.shareId ?? randomHex(16), ...(p ? {} : { transactionId }), ...(shared && { current: { mode: shared.mode, percents: shared.percents ?? undefined } }),
  };
  if (!shared) return { purchase, split: null };
  const order = [h.myMemberId, ...members.map((m) => m.id).filter((id) => id !== h.myMemberId)];
  return {
    purchase,
    split: {
      ratio: ratioOf(shared.shares, order, shared.amountCents), yourShareCents: shared.shares[h.myMemberId] ?? 0,
      owes: members.filter((m) => m.id !== h.myMemberId).map((m) => ({ name: m.name, cents: shared.shares[m.id] ?? 0 })),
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

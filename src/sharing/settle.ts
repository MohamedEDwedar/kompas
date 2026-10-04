import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, shareMembers, shareSettlements, shareSplits, transactions } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { listCreditsAround } from '@/data/repos/transactions';
import { balances, owes, type Entry } from '@/engine/split';
import { cycleFor, type Cycle } from '@/engine/cycle';
import type { CommitmentRow } from '@/engine/budget';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { MATCH_WINDOW_DAYS } from '@/match/receipt';
import { applyShares, shareInfos, type SplitLine } from './yourShare';
import { getHousehold } from './repo';
import { withShareLock } from './sync';

// Household sharing S2 (ruling 8): who owes whom is computed on read from the splits and the settle-ups; nothing is stored per occurrence.
// `buildBalance` is the pure core (the screen's hook and the tests call it without React); `loadBalance` reads the tables (one statement each).

type SplitRow = typeof shareSplits.$inferSelect;
export interface BalanceMember { id: string; name: string; color: string; removedAt: string | null; splitIncomeCents: number | null }
export interface BalanceSettle { id?: number; fromId: string; toId: string; amountCents: number; day: string; transactionId?: number | null }
export interface BalanceEntry {
  kind: 'commitment' | 'purchase'; shareId: string; label: string; payerId: string; amountCents: number; shares: Record<string, number>;
  /** The day the occurrence fell due (commitment) or the purchase was made. */
  day: string; /** When the split was recorded (an ISO instant): the time a purchase row shows. */ at: string | null;
}
/** A shared fixed cost as it stands now (the live window): the amount, your share of it and the ratio. */
export interface FixedShare { commitmentId: number; shareId: string; label: string; categoryKey: string; payerId: string; fullCents: number; yourShareCents: number; ratio: string }
export interface BalanceRow { memberId: string; name: string; cents: number }
export interface BalanceInput {
  me: string; members: BalanceMember[]; splits: SplitRow[]; settlements: BalanceSettle[]; today: string;
  /** The period "Your share" is read for; omitted: no period figures. */
  cycle?: Pick<Cycle, 'start' | 'end'>;
}
export interface Proposal { memberId: string; amountCents: number; day: string; transactionId: number }
export interface BalanceView {
  me: string; members: BalanceMember[];
  /** Positive: they owe you. One row per other member still in the household (and a removed one while a balance is left). */
  rows: BalanceRow[];
  /** What the rows add up to from your side (positive: others owe you). */
  balanceCents: number;
  /** More than one other member: the rows are netted pairs, never "X owes you" as a bilateral debt. */
  netted: boolean;
  yourShareCents: number; periodTotalCents: number; period: { start: string; end: string } | null;
  entries: BalanceEntry[];
  fixed: FixedShare[];
  /** Settle-ups, newest first. */
  settled: (BalanceSettle & { name: string; outgoing: boolean })[];
  sinceDay: string | null; purchaseCount: number;
  /** Only the member who received the money records a settle-up (ruling 8). */
  canSettle: boolean;
  /** Bank credits that equal what a member owes and are not recorded: the creditor is asked "mark as settled?". */
  proposals: Proposal[];
}

const shareJson = (s: string | null): Record<string, number> | null => {
  try { const v = s ? (JSON.parse(s) as unknown) : null; return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : null; } catch { return null; }
};

const monthEnd = (y: number, m: number): string => `${y}-${String(m).padStart(2, '0')}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;

/** Every due occurrence of the commitment splits up to `today`, month by month through applyShares (its windows, cadences, payer-left rule and shares). */
function commitmentEntries(lines: SplitLine[], members: BalanceMember[], me: string, today: string): BalanceEntry[] {
  if (!lines.length) return [];
  const stand: CommitmentRow[] = lines.flatMap((l) => (l.attachedId == null ? [] : [{ id: l.attachedId, label: l.label, amountCents: l.amountCents, cadence: l.cadence as CommitmentRow['cadence'], dueDay: l.dueDay, dueMonth: l.dueMonth, categoryKey: l.categoryKey }]));
  const byId = new Map(lines.map((l) => [l.shareId, l]));
  const first = lines.reduce((a, l) => (l.since < a ? l.since : a), lines[0].since);
  const out: BalanceEntry[] = [];
  const [fy, fm] = first.split('-').map(Number);
  const [ty, tm] = today.split('-').map(Number);
  for (let k = fy * 12 + fm - 1; k <= ty * 12 + tm - 1; k++) {
    const y = Math.floor(k / 12), m = (k % 12) + 1;
    const end = monthEnd(y, m);
    const cycle = { start: `${y}-${String(m).padStart(2, '0')}-01`, end: end < today ? end : today } as Cycle; // an occurrence counts once it is due, today included
    const a = applyShares(stand, lines, members, me, cycle, {});
    for (const l of a.labelled) {
      const line = byId.get(l.shareId)!;
      out.push({ kind: 'commitment', shareId: l.shareId, label: line.label, payerId: line.payerId, amountCents: l.fullCents, shares: l.shares, day: l.due!, at: null });
    }
  }
  return out;
}

export function buildBalance(i: BalanceInput): BalanceView {
  const lines: SplitLine[] = i.splits.flatMap((r): SplitLine[] => r.kind === 'commitment' && r.shareId && r.since && r.cadence && r.categoryKey
    ? [{ shareId: r.shareId, payerId: r.payerId, label: r.label, amountCents: r.amountCents, since: r.since, until: r.until, mode: r.mode, percents: shareJson(r.percentsJson) ?? undefined, cadence: r.cadence, dueDay: r.dueDay, dueMonth: r.dueMonth, categoryKey: r.categoryKey, attachedId: r.attachedId }]
    : []);
  const entries = commitmentEntries(lines, i.members, i.me, i.today);
  for (const r of i.splits) {
    const shares = r.kind === 'purchase' ? shareJson(r.sharesJson) : null;
    if (!shares || !r.shareId) continue;
    entries.push({ kind: 'purchase', shareId: r.shareId, label: r.label, payerId: r.payerId, amountCents: r.amountCents, shares, day: r.since ?? (r.updatedAt ? amsterdamDay(new Date(r.updatedAt)) : i.today), at: r.updatedAt });
  }
  entries.sort((a, b) => a.day.localeCompare(b.day));

  const engine: Entry[] = entries.map((e) => ({ payerId: e.payerId, amountCents: e.amountCents, shares: new Map(Object.entries(e.shares)) }));
  const bal = balances(engine, i.settlements);
  const owing = new Map(owes(bal, i.me).map((o) => [o.memberId, o.cents]));
  const name = new Map(i.members.map((m) => [m.id, m.name]));
  // Everyone else still in the household has a row (zero when square); a member who left stays while a balance is left with them.
  const rows: BalanceRow[] = i.members.filter((m) => m.id !== i.me && (!m.removedAt || owing.get(m.id))).map((m) => ({ memberId: m.id, name: m.name, cents: owing.get(m.id) ?? 0 }));
  const inPeriod = (day: string) => !!i.cycle && day >= i.cycle.start && day <= i.cycle.end;
  const mine = entries.filter((e) => inPeriod(e.day));
  const settled = [...i.settlements].sort((a, b) => b.day.localeCompare(a.day) || (b.id ?? 0) - (a.id ?? 0))
    .map((s) => ({ ...s, outgoing: s.fromId === i.me, name: name.get(s.fromId === i.me ? s.toId : s.fromId) ?? '' }));
  const byShare = new Map(lines.map((l) => [l.shareId, l]));
  const fixed = [...shareInfos({ lines, members: i.members, me: i.me, settles: [] })].map(([commitmentId, f]): FixedShare => {
    const l = byShare.get(f.shareId)!;
    return { commitmentId, shareId: f.shareId, label: l.label, categoryKey: l.categoryKey, payerId: l.payerId, fullCents: f.fullCents, yourShareCents: f.yourShareCents, ratio: f.ratio };
  });
  return {
    me: i.me, members: i.members, rows, balanceCents: rows.reduce((a, r) => a + r.cents, 0), netted: i.members.filter((m) => !m.removedAt && m.id !== i.me).length > 1,
    yourShareCents: mine.reduce((a, e) => a + (e.shares[i.me] ?? 0), 0), periodTotalCents: mine.reduce((a, e) => a + e.amountCents, 0),
    period: i.cycle ? { start: i.cycle.start, end: i.cycle.end } : null,
    entries, fixed, settled, sinceDay: entries[0]?.day ?? null, purchaseCount: entries.filter((e) => e.kind === 'purchase').length,
    canSettle: rows.some((r) => r.cents > 0), proposals: [],
  };
}

/** The balance as this phone sees it, null without a household: one statement per table, and one for the bank credits when someone owes me. */
export async function loadBalance(db: Db, now: Date): Promise<BalanceView | null> {
  const h = await getHousehold(db);
  if (!h) return null;
  const members = await db.select({ id: shareMembers.id, name: shareMembers.name, color: shareMembers.color, removedAt: shareMembers.removedAt, splitIncomeCents: shareMembers.splitIncomeCents }).from(shareMembers).orderBy(asc(shareMembers.joinedAt), asc(shareMembers.id));
  const splits = await db.select().from(shareSplits).orderBy(asc(shareSplits.id));
  const settlements = await db.select().from(shareSettlements).orderBy(asc(shareSettlements.id));
  const payday = (await getSetting<number>(db, 'payday')) ?? 1;
  const today = amsterdamDay(now);
  const v = buildBalance({ me: h.myMemberId, members, splits, settlements, today, cycle: cycleFor(payday, now) });
  const owed = v.rows.filter((r) => r.cents > 0);
  if (owed.length) {
    // A credit of exactly what a member owes, in the last 14 days and claimed by nothing: proposed, never recorded silently.
    const credits = await listCreditsAround(db, addDays(today, -7), 7);
    for (const r of owed) {
      const c = credits.find((x) => x.amountCents === r.cents);
      if (c) v.proposals.push({ memberId: r.memberId, amountCents: c.amountCents, day: c.bookingDate, transactionId: c.id });
    }
  }
  return v;
}

type Credit = Awaited<ReturnType<typeof listCreditsAround>>[number];
async function link(db: Db, settleId: number, c: Credit, transfer: number | null): Promise<boolean> {
  await db.update(shareSettlements).set({ transactionId: c.id }).where(eq(shareSettlements.id, settleId));
  if (transfer != null && c.categorySource !== 'manual') await db.update(transactions).set({ categoryId: transfer, categorySource: 'rule', promptVersion: null }).where(eq(transactions.id, c.id));
  return true;
}

/**
 * The owner picked the bank credit that paid this settle-up (a proposal): link it now when it is still unclaimed and equals the amount. False otherwise (the matcher may still link it later).
 */
export const linkSettlement = (db: Db, settleId: number, transactionId: number): Promise<boolean> => withShareLock(async () => {
  const s = (await db.select().from(shareSettlements).where(eq(shareSettlements.id, settleId)))[0];
  if (!s || s.transactionId != null) return false;
  const c = (await listCreditsAround(db, s.day, 366)).find((x) => x.id === transactionId && x.amountCents === s.amountCents);
  if (!c) return false;
  const transfer = (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'overboeking')).limit(1))[0]?.id ?? null;
  return link(db, settleId, c, transfer);
});

/**
 * Links each unlinked settle-up this phone received to the bank credit that paid it: the same amount within MATCH_WINDOW_DAYS, claimed by nothing
 * else. The credit becomes an own transfer (`overboeking`) unless the owner categorised it. IBANs are never compared. The balance never moves on
 * a link (it moved when the settle-up was recorded). Idempotent; serialised with every other writer of shared records.
 */
export const matchSettlements = (db: Db, _now: Date): Promise<{ linked: number }> => withShareLock(async () => {
  const h = await getHousehold(db);
  if (!h) return { linked: 0 };
  const open = await db.select().from(shareSettlements).where(and(eq(shareSettlements.toId, h.myMemberId), isNull(shareSettlements.transactionId))).orderBy(asc(shareSettlements.id));
  if (!open.length) return { linked: 0 };
  const transfer = (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'overboeking')).limit(1))[0]?.id ?? null;
  let linked = 0;
  for (const s of open) {
    const c = (await listCreditsAround(db, s.day, MATCH_WINDOW_DAYS)).find((x) => x.amountCents === s.amountCents);
    if (c && (await link(db, s.id, c, transfer))) linked++;
  }
  return { linked };
});

import { asc } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareMembers, type shareSplits } from '@/data/schema';
import { currentCycle } from '@/data/repos/currentCycle';
import { knownPayers, listSettleCredits, type SettleCredit } from '@/data/repos/settleRows';
import { balances, othersPart, owes, sharesOfPresent, sumSplits, type Entry } from '@/engine/split';
import type { Cycle } from '@/engine/cycle';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { listSettlements, listSplits } from '@/data/repos/split';
import { countsOn, lateOf, occurrencesOf, shareInfos, type SplitLine } from './yourShare';
import { noDebtRule } from './debt';
import { getHousehold } from './repo';

// Household sharing S2 (ruling 8): who owes whom is computed on read from the splits and the settle-ups; nothing is stored per occurrence.
// `buildBalance` is the pure core (the screen's hook and the tests call it without React); `loadBalance` reads the tables (one statement each).

type SplitRow = typeof shareSplits.$inferSelect;
export interface BalanceMember { id: string; name: string; color: string; removedAt: string | null; splitIncomeCents: number | null; joinedAt?: string | null }
export interface BalanceSettle { id?: number; shareId?: string | null; createdAt?: string; fromId: string; toId: string; amountCents: number; day: string; transactionId?: number | null }
export interface BalanceEntry {
  /** A correction is a change to a shared purchase made later (money back, another division, no longer shared): its amount and parts may be below zero. */
  kind: 'commitment' | 'purchase' | 'correction'; shareId: string; label: string; payerId: string; amountCents: number; shares: Record<string, number>;
  /** The day the occurrence fell due (commitment) or the purchase was made. */
  day: string; /** When the split was recorded (an ISO instant): the time a purchase row shows. */ at: string | null;
  /** The day it counts in "your share" of a period, as in Left to spend: its own, or when that lay in a period that was closed by then, the day this phone heard of it (D-2, I-2). */
  counts: string;
}
/** A shared fixed cost as it stands now (the live window): the amount, your share of it and the ratio. */
export interface FixedShare { commitmentId: number; shareId: string; label: string; categoryKey: string; payerId: string; fullCents: number; yourShareCents: number; ratio: string }
export interface BalanceRow { memberId: string; name: string; cents: number }
export interface BalanceInput {
  me: string; members: BalanceMember[]; splits: SplitRow[]; settlements: BalanceSettle[]; today: string;
  /** The period "Your share" is read for; omitted: no period figures. */
  cycle?: Pick<Cycle, 'start' | 'end'>;
  payday?: number | null;
}
/** A credit that may have paid what a member owes. `amountCents` is what came in: also another amount than is owed, when the account is known as theirs. */
export interface Proposal {
  memberId: string; amountCents: number; day: string; transactionId: number;
  /** Who paid, as the bank names them. */
  from?: string;
  /** Another member it can be from just as well: the owner is asked which of the two (E-5). */
  or?: string;
  /** The account is one person's and not known yet: a Yes makes it known, and the next payment from it is recorded without a question. */
  keeps?: true;
}
export interface BalanceView {
  me: string; members: BalanceMember[];
  /** Positive: they owe you. One row per other member still in the household (and a removed one while a balance is left). */
  rows: BalanceRow[];
  /** What the rows add up to from your side (positive: others owe you). */
  balanceCents: number;
  /** More than one other member: the rows are netted pairs, never "X owes you" as a bilateral debt. */
  netted: boolean;
  yourShareCents: number; periodTotalCents: number; period: { start: string; end: string } | null;
  /** Each member's own balance with all the others together (positive: they are owed), of which the rows are the netted pairs. */
  nets: Record<string, number>;
  /** The purchases that count in the period (all of them without a period), oldest first, each as it stands now: what the screen lists. The commitment occurrences and the corrections are folded into the figures, never carried. */
  entries: BalanceEntry[];
  /** The bills of the others' fixed costs that this phone heard of late and that count in the period instead of on their own day. */
  late: BalanceEntry[];
  fixed: FixedShare[];
  /** Settle-ups, newest first. */
  settled: (BalanceSettle & { name: string; outgoing: boolean })[];
  sinceDay: string | null; purchaseCount: number;

  /** Bank credits that may be a payment of what a member owes and are not recorded: the creditor is asked "mark as settled?". One for each member. */
  proposals: Proposal[];
}

const shareJson = (s: string | null): Record<string, number> | null => {
  try { const v = s ? (JSON.parse(s) as unknown) : null; return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : null; } catch { return null; }
};

/** The shared fixed costs, each with what of it this phone heard of late, as every page counts it. */
function linesOf(i: Pick<BalanceInput, 'splits' | 'payday'>): SplitLine[] {
  const lines = i.splits.flatMap(lineOf), of = new Map(i.splits.map((r) => [r.shareId, r]));
  const late = lateOf(lines.map((l) => ({ ...l, countedOn: of.get(l.shareId)?.countedOn ?? null, updatedAt: of.get(l.shareId)?.updatedAt ?? null })), i.payday ?? null);
  return lines.map((l) => (late.has(l.shareId) ? { ...l, late: late.get(l.shareId) } : l));
}
const lineOf = (r: SplitRow): SplitLine[] => r.kind === 'commitment' && r.shareId && r.since && r.cadence && r.categoryKey
  ? [{ shareId: r.shareId, payerId: r.payerId, label: r.label, amountCents: r.amountCents, since: r.since, until: r.until, mode: r.mode, percents: shareJson(r.percentsJson) ?? undefined, cadence: r.cadence, dueDay: r.dueDay, dueMonth: r.dueMonth, categoryKey: r.categoryKey, attachedId: r.attachedId }]
  : [];

/** The day a purchase or a correction is of. */
const dayOf = (r: Pick<SplitRow, 'since' | 'updatedAt'>, today: string): string => r.since ?? (r.updatedAt ? amsterdamDay(new Date(r.updatedAt)) : today);

/**
 * Each shared purchase and each correction of one. A member who had left before the purchase was made has no part of it: that falls back to the payer
 * (your share, data/repos/myShare.ts, does the same), and what somebody paid after they left is not shared. Corrections follow their purchase in both.
 */
function purchaseEntries(i: Pick<BalanceInput, 'members' | 'splits' | 'today'>): BalanceEntry[] {
  const left = new Map(i.members.flatMap((m) => (m.removedAt ? [[m.id, amsterdamDay(new Date(m.removedAt))] as const] : [])));
  const boughtOn = new Map(i.splits.flatMap((r) => (r.kind === 'purchase' && r.purchaseShareId ? [[r.purchaseShareId, dayOf(r, i.today)] as const] : [])));
  return i.splits.flatMap((r): BalanceEntry[] => {
    const shares = r.kind === 'commitment' ? null : shareJson(r.sharesJson);
    if (!shares || !r.shareId || r.kind === 'commitment') return [];
    const day = dayOf(r, i.today);
    const bought = (r.kind === 'correction' && r.purchaseShareId && boughtOn.get(r.purchaseShareId)) || day;
    const gone = (id: string) => bought > (left.get(id) ?? '9999-12-31');
    if (gone(r.payerId)) return [];
    return [{ kind: r.kind, shareId: r.shareId, label: r.label, payerId: r.payerId, amountCents: r.amountCents, shares: sharesOfPresent(shares, r.payerId, gone), day, at: r.updatedAt, counts: r.countedOn ?? day }];
  });
}

/** Every entry the balance is made of, oldest first: each occurrence behind us of a commitment split, each purchase split and each correction of one. */
export function balanceEntries(i: Pick<BalanceInput, 'me' | 'members' | 'splits' | 'today' | 'payday'>, lines = linesOf(i)): BalanceEntry[] {
  const costs = occurrencesOf(lines, i.members, i.me, i.today)
    .map(({ line, amountCents, shares, due }): BalanceEntry => ({ kind: 'commitment', shareId: line.shareId, label: line.label, payerId: line.payerId, amountCents, shares, day: due, at: null, counts: countsOn(line, due) }));
  return [...costs, ...purchaseEntries(i)].sort((a, b) => a.day.localeCompare(b.day));
}

/** The purchases as they stand now, for the screen's list: each with its corrections in it. One that nobody shares any more is not listed. */
function purchasesNow(i: Pick<BalanceInput, 'splits'>, entries: readonly BalanceEntry[]): BalanceEntry[] {
  const of = new Map(i.splits.map((r) => [r.shareId, r.purchaseShareId]));
  const later = new Map<string, BalanceEntry[]>();
  for (const e of entries) { const id = e.kind === 'correction' ? of.get(e.shareId) : null; if (id) later.set(id, [...(later.get(id) ?? []), e]); }
  return entries.filter((e) => e.kind === 'purchase').flatMap((e) => {
    const now = sumSplits([e, ...(later.get(of.get(e.shareId) ?? '') ?? [])]);
    return now.amountCents > 0 && othersPart(now.shares, e.payerId) > 0 ? [{ ...e, ...now }] : [];
  });
}

/** Everyone else still in the household has a row (zero when square); a member who left stays while a balance is left with them. */
function rowsOf(members: readonly BalanceMember[], me: string, bal: ReadonlyMap<string, number>): BalanceRow[] {
  const owing = new Map(owes(bal, me).map((o) => [o.memberId, o.cents]));
  return members.filter((m) => m.id !== me && (!m.removedAt || owing.get(m.id))).map((m) => ({ memberId: m.id, name: m.name, cents: owing.get(m.id) ?? 0 }));
}
/** What the rows become when this member pays me `amountCents` more. */
export function rowsAfter(v: Pick<BalanceView, 'me' | 'members' | 'nets'>, memberId: string, amountCents: number): BalanceRow[] {
  const bal = new Map(Object.entries(v.nets));
  bal.set(memberId, (bal.get(memberId) ?? 0) + amountCents);
  bal.set(v.me, (bal.get(v.me) ?? 0) - amountCents);
  return rowsOf(v.members, v.me, bal);
}

export function buildBalance(i: BalanceInput): BalanceView {
  const lines = linesOf(i);
  const entries = balanceEntries(i, lines);

  const engine: Entry[] = entries.map((e) => ({ payerId: e.payerId, amountCents: e.amountCents, shares: new Map(Object.entries(e.shares)) }));
  const bal = balances(engine, i.settlements);
  const name = new Map(i.members.map((m) => [m.id, m.name]));
  const rows = rowsOf(i.members, i.me, bal);
  const inPeriod = (day: string) => !!i.cycle && day >= i.cycle.start && day <= i.cycle.end;
  const mine = entries.filter((e) => inPeriod(e.counts));
  const bought = purchasesNow(i, entries);
  const listed = bought.filter((e) => !i.cycle || inPeriod(e.counts));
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
    nets: Object.fromEntries(bal), entries: listed, late: mine.filter((e) => e.kind === 'commitment' && e.counts !== e.day), fixed, settled, sinceDay: entries[0]?.day ?? null, purchaseCount: bought.length,
    proposals: [],
  };
}

/** How far back a payment is looked for: a statement or a file can come weeks after the money. */
export const LOOK_BACK_DAYS = 31;

/**
 * At most one credit for each member who owes. In this order: exactly what they owe from an account known as theirs, exactly what they owe from an account
 * nobody knows yet, another amount from their own; each credit once. Last, for a member without an account of their own in `known`: exactly what they owe
 * from an account that is known as another member's. Two can pay from one account, so that credit may be offered for both, and the owner says whose it is (`or`).
 */
export function proposeCredits(owed: readonly BalanceRow[], credits: readonly SettleCredit[], known: ReadonlySet<string> = new Set()): Proposal[] {
  const theirs = (r: BalanceRow, c: SettleCredit) => c.payers.includes(r.memberId);
  const exact = (r: BalanceRow, c: SettleCredit) => c.amountCents === r.cents;
  const steps: ((r: BalanceRow, c: SettleCredit) => boolean)[] = [(r, c) => exact(r, c) && theirs(r, c), (r, c) => exact(r, c) && !c.payers.length, theirs];
  const found = new Map<string, SettleCredit>();
  for (const fits of steps) {
    for (const r of owed) {
      const c = found.has(r.memberId) ? undefined : credits.find((x) => fits(r, x) && ![...found.values()].includes(x));
      if (c) found.set(r.memberId, c);
    }
  }
  return owed.flatMap((r) => {
    const c = found.get(r.memberId) ?? (known.has(r.memberId) ? undefined : credits.find((x) => exact(r, x) && x.payers.length > 0));
    if (!c) return [];
    // Exactly what another member owes as well, who has no account that the app would know them by: it can be from either.
    const or = exact(r, c) ? owed.find((o) => o !== r && exact(o, c) && (theirs(o, c) || !known.has(o.memberId)))?.memberId : undefined;
    const keeps = c.personal && !c.payers.length && !c.ofIncome && exact(r, c) && !or;
    return [{ memberId: r.memberId, amountCents: c.amountCents, day: c.bookingDate, transactionId: c.id, ...(c.name && { from: c.name }), ...(or && { or }), ...(keeps && { keeps }) }];
  });
}

/** What the balance is made of on this phone, null without a household: one statement per table. */
export async function balanceInput(db: Db, now: Date): Promise<BalanceInput | null> {
  const h = await getHousehold(db);
  if (!h) return null;
  const members = await db.select({ id: shareMembers.id, name: shareMembers.name, color: shareMembers.color, removedAt: shareMembers.removedAt, splitIncomeCents: shareMembers.splitIncomeCents, joinedAt: shareMembers.joinedAt }).from(shareMembers).orderBy(asc(shareMembers.joinedAt), asc(shareMembers.id));
  const splits = await listSplits(db);
  const settlements = await listSettlements(db);
  const { cycle, payday } = await currentCycle(db, now); // Today's own period, so that "your share" is what Left to spend counts
  return { me: h.myMemberId, members, splits, settlements, today: amsterdamDay(now), cycle, payday };
}

/** What the balance becomes when this purchase is shared no longer: its split and every later change of it add up to nothing then. */
export async function balanceWithout(db: Db, purchaseId: number, now: Date): Promise<BalanceView | null> {
  const i = await balanceInput(db, now);
  return i && buildBalance({ ...i, splits: i.splits.filter((s) => s.kind === 'commitment' || s.attachedId !== purchaseId) });
}

/** The balance as this phone sees it, null without a household; one more statement for the bank credits when someone owes me. */
export async function loadBalance(db: Db, now: Date): Promise<BalanceView | null> {
  const i = await balanceInput(db, now);
  if (!i) return null;
  const v = buildBalance(i);
  const owed = v.rows.filter((r) => r.cents > 0);
  if (owed.length) {
    const noDebt = await noDebtRule(db);
    const credits = (await listSettleCredits(db, addDays(i.today, -LOOK_BACK_DAYS), i.today)).filter((c) => !noDebt({ transactionId: c.id }));
    v.proposals.push(...proposeCredits(owed, credits, owed.length > 1 || credits.some((c) => c.payers.length) ? await knownPayers(db) : undefined));
  }
  return v;
}

import { addDays, daysBetween } from '@/lib/dateMath';
import { dueDate, dueDates } from './budget';
import type { Cycle } from './cycle';

// Clarity C1, decision 7: what is owed, derived from the purchases and the payments, and the instalments that fall due in a cycle. Pure.
export interface Instalment { due: string; amountCents: number }
export interface ScheduleSource { amountCents: number; plan: 'pay_later_30' | 'in_3' | 'financing'; firstDue: string | null; scheduleJson: string | null }

/** The instalment table of one purchase: the mail's own, else computed from the plan (pay later: one part; in 3: today, +30, +60 days, the cents shared so they add up). */
export function scheduleOf(p: ScheduleSource): Instalment[] {
  if (p.scheduleJson) {
    try {
      const table = JSON.parse(p.scheduleJson) as Instalment[];
      if (Array.isArray(table) && table.length) return table;
    } catch { /* an unreadable table: the plan's */ }
  }
  if (!p.firstDue) return [];
  if (p.plan === 'pay_later_30') return [{ due: p.firstDue, amountCents: p.amountCents }];
  if (p.plan === 'in_3') {
    const part = Math.floor(p.amountCents / 3);
    const rest = p.amountCents - part * 3;
    return [0, 30, 60].map((d, i) => ({ due: addDays(p.firstDue!, d), amountCents: part + (i < rest ? 1 : 0) }));
  }
  return [];
}

/** A table for another amount: the same days, in equal parts (the cents shared so they add up). */
export function spreadOver(table: Instalment[], cents: number): Instalment[] {
  const part = Math.floor(cents / table.length), rest = cents - part * table.length;
  return table.map((x, i) => ({ due: x.due, amountCents: part + (i < rest ? 1 : 0) })).filter((x) => x.amountCents > 0);
}

/** What an order says its instalments were, before a refund lowered them: the mail's own table, else its plan's from the order's day. */
export function tableAsOrdered(totalCents: number, bnplJson: string | null, day: string): Instalment[] {
  type Said = { plan?: string; instalments?: { due: string; amount_cents: number }[] } | null;
  let b: Said;
  try { b = JSON.parse(bnplJson ?? 'null') as Said; } catch { b = null; } // unreadable: pay later
  if (b?.instalments?.length) return b.instalments.map((i) => ({ due: i.due, amountCents: i.amount_cents }));
  const plan = b?.plan === 'pay_in_3' ? 'in_3' : b?.plan === 'financing' ? 'financing' : 'pay_later_30';
  return scheduleOf({ amountCents: totalCents, plan, firstDue: plan === 'pay_later_30' ? addDays(day, 30) : day, scheduleJson: null });
}

/**
 * `day`: when the order was placed (else its `createdAt`); `byHand`: the owner added it, perhaps long after, so any payment can be for it.
 * `table`: its instalments as ordered; `orderedCents`, `loweredOn`: its price before a part refund, and the day of the last one.
 */
export interface OwedOrder { id: number; amountCents: number; createdAt: string; day?: string; byHand?: boolean; table?: Instalment[]; orderedCents?: number; loweredOn?: string | null }
/** An order refunded in full: nothing is owed on it any more, but what was paid on it paid nothing else. */
export interface RefundedOrder { day: string; refundedAt: string; totalCents: number; table: Instalment[] }
export interface Payment { day: string; amountCents: number }

// A debit is booked on the order's day or later; a mail can date its order a few days late, and a refund can cross a payment.
const GRACE_DAYS = 3;

/**
 * One order as the payments meet it. `from`, `until`: the days of the payments that can be for it. `owed`: its price now (a refunded order:
 * nothing); `top`: the most that was paid on it. `whole`: a refunded order may have been paid all at once.
 */
interface Side { id: number | null; day: string; from: string; until: string; owed: number; top: number; paid: number; parts: Instalment[]; whole: number; refundedOn: string | null }

const sideOf = (o: OwedOrder): Side => {
  const day = o.day ?? o.createdAt.slice(0, 10);
  return { id: o.id, day, from: o.byHand ? '' : addDays(day, -GRACE_DAYS), until: '9999', owed: o.amountCents, top: Math.max(o.amountCents, o.orderedCents ?? 0), paid: 0, parts: [...(o.table ?? [])], whole: 0, refundedOn: o.loweredOn ?? null };
};
const sideOfRefunded = (r: RefundedOrder): Side => (
  { id: null, day: r.day, from: addDays(r.day, -GRACE_DAYS), until: addDays(r.refundedAt, GRACE_DAYS), owed: 0, top: Infinity, paid: 0, parts: [...r.table], whole: r.totalCents, refundedOn: r.refundedAt }
);
const open = (s: Side) => Math.max(0, s.owed - s.paid);

/**
 * The order this payment is exactly an instalment of: the nearest due day first. An order that owes less than the payment (it was paid, or a
 * refund lowered it below its old price) comes after one that owes it all: when both fall due on one day, and after that refund whatever
 * the days. `part`: which instalment; -1: all of it at once.
 */
function exactFit(sides: Side[], p: Payment): { side: Side; part: number } | null {
  const same = (cents: number) => cents > 0 && Math.abs(cents - p.amountCents) <= 1;
  let best: { side: Side; part: number; rank: number } | null = null;
  for (const side of sides) {
    if (side.paid >= side.top) continue;
    const away = (x: Instalment) => Math.abs(daysBetween(x.due, p.day));
    const fits = side.parts.flatMap((x, part) => (same(x.amountCents) ? [{ part, away: away(x) }] : []));
    if (same(side.whole)) fits.push({ part: -1, away: Math.min(...side.parts.map(away), 999) });
    const less = open(side) < p.amountCents - 1; // the cent of rounding, as in `same`
    const last = less && side.refundedOn != null && p.day > side.refundedOn ? 1e6 : 0; // more than any number of days
    for (const f of fits) {
      const rank = last + 2 * f.away + (less ? 1 : 0);
      if (!best || rank < best.rank) best = { side, part: f.part, rank };
    }
  }
  return best;
}

/**
 * The payments over the orders, day by day. One of exactly an instalment paid that one; any other, and what is left of it, goes to the oldest
 * order still open. Each payment is placed before the next one is looked at, on orders placed before it, so one that could pay something is
 * never lost. What was paid on an order that was refunded, or above a price that a refund lowered, pays no other order.
 * `paid`: per order; `lost`: what paid nothing.
 */
function divide(orders: OwedOrder[], payments: Payment[], refunded: RefundedOrder[]): { paid: Map<number, number>; lost: number } {
  const sides = [...orders.map(sideOf), ...refunded.map(sideOfRefunded)]
    .sort((a, b) => a.day.localeCompare(b.day) || (a.parts[0]?.due ?? '').localeCompare(b.parts[0]?.due ?? '') || (a.id ?? 0) - (b.id ?? 0));
  let lost = 0;
  for (const p of [...payments].sort((a, b) => a.day.localeCompare(b.day))) {
    const able = sides.filter((s) => s.from <= p.day && p.day <= s.until);
    let rest = p.amountCents;
    const take = (s: Side, room: number) => { const cents = Math.min(rest, room); s.paid += cents; rest -= cents; };
    const fit = exactFit(able, p);
    if (fit) {
      fit.side.parts = fit.part < 0 ? [] : fit.side.parts.filter((_, i) => i !== fit.part);
      fit.side.whole = 0;
      take(fit.side, fit.side.top - fit.side.paid);
    }
    for (const s of able) take(s, open(s));
    lost += rest;
  }
  return { paid: new Map(sides.flatMap((s) => (s.id == null ? [] : [[s.id, s.paid] as const]))), lost };
}

/** What is still open per order once the payments are divided over them, and the total. Never below zero. */
export function deriveRemaining(orders: OwedOrder[], payments: Payment[], refunded: RefundedOrder[] = []): { remaining: Map<number, number>; balanceCents: number } {
  const { paid } = divide(orders, payments, refunded);
  const remaining = new Map(orders.map((o) => [o.id, Math.max(0, o.amountCents - paid.get(o.id)!)]));
  return { remaining, balanceCents: [...remaining.values()].reduce((a, v) => a + v, 0) };
}

/** Every payment is explained by an order that was refunded: with no order left, nothing is owed, and that is known. */
export const allRefunded = (payments: Payment[], refunded: RefundedOrder[]): boolean => payments.length > 0 && divide([], payments, refunded).lost === 0;

export interface LiabilityFacts {
  id: number; label: string;
  balanceKnown: boolean; balanceCents: number;
  instalmentCents: number | null; dueDay: number | null;
  schedule: { merchant: string; due: string; amountCents: number }[];
  /** The same parts per order, with what is still open of it: Due and the Agenda list what has not been paid. */
  orders?: { amountCents: number; remainingCents: number; parts: { merchant: string; due: string; amountCents: number }[] }[];
}
/** The day of a learned instalment, as a cost of every month. */
const learnedOn = (dueDay: number) => ({ cadence: 'monthly' as const, dueDay, dueMonth: null });

/**
 * The debts as they are on `day`, a later payday: a learned instalment with a known balance has been paid on every due day from `today` on, and the last one is what is
 * then left of it (Clarity C7, C-67). A debt with a table says itself what is to be paid when.
 */
export const owedOn = (ls: readonly LiabilityFacts[], today: string, day: string): LiabilityFacts[] => ls.map((l) => {
  if (l.schedule.length || !l.balanceKnown || l.instalmentCents == null || l.dueDay == null) return l;
  const balanceCents = l.balanceCents - l.instalmentCents * dueDates(learnedOn(l.dueDay), { start: today, end: addDays(day, -1) }).length;
  return { ...l, balanceCents, instalmentCents: Math.min(l.instalmentCents, Math.max(0, balanceCents)) };
});

export interface DueInstalment { liabilityId: number; label: string; date: string; amountCents: number }

/**
 * Every instalment due inside the cycle, paid or not (like the fixed costs due): the purchases' tables; for a liability with no table the
 * learned instalment on its due day, while something is owed or the balance is unknown. A table wins over the learned amount.
 */
export function instalmentsDue(ls: LiabilityFacts[], cycle: Cycle): DueInstalment[] {
  const out: DueInstalment[] = [];
  for (const l of ls) {
    if (l.schedule.length) {
      for (const s of l.schedule) if (s.due >= cycle.start && s.due <= cycle.end) out.push({ liabilityId: l.id, label: s.merchant ? `${l.label} · ${s.merchant}` : l.label, date: s.due, amountCents: s.amountCents });
      continue;
    }
    if (l.instalmentCents == null || l.dueDay == null || (l.balanceKnown && l.balanceCents <= 0)) continue;
    const date = dueDate(learnedOn(l.dueDay), cycle); // one of two in a long period, as Left to spend takes a fixed cost (cycleQuantities)
    if (date) out.push({ liabilityId: l.id, label: l.label, date, amountCents: l.instalmentCents });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

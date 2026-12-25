import { addDays, daysBetween } from '@/lib/dateMath';
import { dueDate } from './budget';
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
  try { b = JSON.parse(bnplJson ?? 'null') as Said; } catch { b = null; } // unreadable: pay later| null = null;
  try { b = JSON.parse(bnplJson ?? 'null') as typeof b; } catch { /* unreadable: pay later */ }
  if (b?.instalments?.length) return b.instalments.map((i) => ({ due: i.due, amountCents: i.amount_cents }));
  const plan = b?.plan === 'pay_in_3' ? 'in_3' : b?.plan === 'financing' ? 'financing' : 'pay_later_30';
  return scheduleOf({ amountCents: totalCents, plan, firstDue: plan === 'pay_later_30' ? addDays(day, 30) : day, scheduleJson: null });
}

/** `day`: when the order was placed (else its `createdAt`). `table`: its instalments as ordered; `orderedCents`: its price before a part refund. */
export interface OwedOrder { id: number; amountCents: number; createdAt: string; day?: string; table?: Instalment[]; orderedCents?: number }
/** An order refunded in full: nothing is owed on it any more, but what was paid on it paid nothing else. */
export interface RefundedOrder { day: string; refundedAt: string; totalCents: number; table: Instalment[] }
export interface Payment { day: string; amountCents: number }

// A debit is booked on the order's day or later; a mail can date its order a few days late, and a refund can cross a payment.
const GRACE_DAYS = 3;
const placedBy = (orderDay: string, p: Payment) => addDays(orderDay, -GRACE_DAYS) <= p.day;
const byDay = (payments: Payment[]) => [...payments].sort((a, b) => a.day.localeCompare(b.day));
const dayOf = (o: OwedOrder) => o.day ?? o.createdAt.slice(0, 10);

/**
 * The payments that say which order they paid: of exactly an instalment that is still open, the nearest due day first; for a refunded order
 * also of its whole price at once, and only up to its refund. `paid` per order; `rest`: the payments that say nothing.
 */
function payExact(orders: OwedOrder[], payments: Payment[], refunded: RefundedOrder[]): { paid: Map<number, number>; rest: Payment[] } {
  const paid = new Map(orders.map((o) => [o.id, 0]));
  const room = (o: OwedOrder) => Math.max(o.amountCents, o.orderedCents ?? 0) - paid.get(o.id)!;
  const sides = [
    ...orders.map((o) => ({ owed: o as OwedOrder | null, from: dayOf(o), until: null as string | null, whole: 0, parts: [...(o.table ?? [])] })),
    ...refunded.map((r) => ({ owed: null as OwedOrder | null, from: r.day, until: addDays(r.refundedAt, GRACE_DAYS) as string | null, whole: r.totalCents, parts: [...r.table] })),
  ].sort((a, b) => a.from.localeCompare(b.from));
  const rest: Payment[] = [];
  for (const p of byDay(payments)) {
    const same = (cents: number) => cents > 0 && Math.abs(cents - p.amountCents) <= 1;
    let best: { side: (typeof sides)[number]; part: number; away: number } | null = null; // part -1: all of it
    for (const side of sides) {
      if (!placedBy(side.from, p) || (side.until != null && p.day > side.until) || (side.owed && room(side.owed) <= 0)) continue;
      const tries = side.parts.flatMap((x, part) => (same(x.amountCents) ? [{ part, away: Math.abs(daysBetween(x.due, p.day)) }] : []));
      if (same(side.whole)) tries.push({ part: -1, away: Math.min(...side.parts.map((x) => Math.abs(daysBetween(x.due, p.day))), 999) });
      for (const t of tries) if (!best || t.away < best.away) best = { side, ...t };
    }
    if (!best) { rest.push(p); continue; }
    const { side, part } = best;
    if (part < 0) { side.parts = []; side.whole = 0; } else { side.parts.splice(part, 1); side.whole = 0; }
    if (!side.owed) continue;
    const take = Math.min(p.amountCents, room(side.owed));
    paid.set(side.owed.id, paid.get(side.owed.id)! + take);
    if (take < p.amountCents) rest.push({ ...p, amountCents: p.amountCents - take }); // the cent of rounding
  }
  return { paid, rest };
}

/**
 * What is still open per order once the payments are divided over them, and the total. A payment of exactly an instalment paid that one;
 * the others go to the oldest order still open. A payment pays no order placed after it, and what was paid on an order that was refunded,
 * or above a price that a refund lowered, pays no other order. Never below zero.
 */
export function deriveRemaining(orders: OwedOrder[], payments: Payment[], refunded: RefundedOrder[] = []): { remaining: Map<number, number>; balanceCents: number } {
  const { paid, rest } = payExact(orders, payments, refunded);
  const oldestFirst = [...orders].sort((a, b) => dayOf(a).localeCompare(dayOf(b)) || (a.table?.[0]?.due ?? '').localeCompare(b.table?.[0]?.due ?? '') || a.id - b.id);
  for (const p of byDay(rest)) {
    let left = p.amountCents;
    for (const o of oldestFirst) {
      if (left <= 0 || !placedBy(dayOf(o), p)) break; // later orders were placed later still
      const take = Math.min(left, Math.max(0, o.amountCents - paid.get(o.id)!));
      paid.set(o.id, paid.get(o.id)! + take);
      left -= take;
    }
  }
  const remaining = new Map(orders.map((o) => [o.id, Math.max(0, o.amountCents - paid.get(o.id)!)]));
  return { remaining, balanceCents: [...remaining.values()].reduce((a, v) => a + v, 0) };
}

/** Every payment is explained by an order that was refunded: with no order left, nothing is owed, and that is known. */
export const allRefunded = (payments: Payment[], refunded: RefundedOrder[]): boolean => payments.length > 0 && payExact([], payments, refunded).rest.length === 0;

export interface LiabilityFacts {
  id: number; label: string;
  balanceKnown: boolean; balanceCents: number;
  instalmentCents: number | null; dueDay: number | null;
  schedule: { merchant: string; due: string; amountCents: number }[];
}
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
    const date = dueDate({ id: l.id, label: l.label, amountCents: l.instalmentCents, cadence: 'monthly', dueDay: l.dueDay, dueMonth: null, categoryKey: '' }, cycle);
    if (date) out.push({ liabilityId: l.id, label: l.label, date, amountCents: l.instalmentCents });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

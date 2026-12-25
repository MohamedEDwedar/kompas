import { addDays } from '@/lib/dateMath';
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

/** What is still open per purchase once the payments are taken off, the oldest purchase first (never below zero), and the total. */
export function deriveRemaining(purchases: { id: number; amountCents: number; createdAt: string }[], paidCents: number): { remaining: Map<number, number>; balanceCents: number } {
  let left = paidCents;
  const remaining = new Map<number, number>();
  for (const p of [...purchases].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id)) {
    const take = Math.min(left, p.amountCents);
    left -= take;
    remaining.set(p.id, p.amountCents - take);
  }
  return { remaining, balanceCents: [...remaining.values()].reduce((a, v) => a + v, 0) };
}

export interface LiabilityFacts {
  id: number; label: string;
  balanceKnown: boolean; balanceCents: number;
  instalmentCents: number | null; dueDay: number | null;
  schedule: { merchant: string; due: string; amountCents: number }[];
  /** The same parts per order, with what is still open of it: Due and the Agenda list what has not been paid. */
  orders?: { amountCents: number; remainingCents: number; parts: { merchant: string; due: string; amountCents: number }[] }[];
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

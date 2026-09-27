import { addDays } from '@/lib/dateMath';

// Phase 6b Task 8 (phone spec §15.6, build spec §21.6): the Sunday weekly review. Dates are Amsterdam days
// ('yyyy-MM-dd'); the weekday is read in UTC from the date itself, so the host's zone never matters. Pure.
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 = Sunday

export function weekBounds(today: string): { weekStart: string; weekEnd: string } {
  const weekStart = addDays(today, -((weekday(today) + 6) % 7));
  return { weekStart, weekEnd: addDays(weekStart, 6) };
}

/** '2026-W37': the ISO week (the week of its Thursday). */
export function isoWeek(iso: string): string {
  const thursday = addDays(iso, 3 - ((weekday(iso) + 6) % 7));
  const year = Number(thursday.slice(0, 4));
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.floor((Date.parse(`${thursday}T00:00:00Z`) - jan1) / 86_400_000 / 7) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Sunday, and this week's review not done yet. */
export const reviewDue = (today: string, completedWeek: string | null): boolean => weekday(today) === 0 && isoWeek(today) !== completedWeek;

export interface ReviewInput {
  variableThisWeekCents: number;
  limitsCents: number; // the cycle's budget limits together
  cycleDays: number;
  topMerchants: { name: string; cents: number }[]; // this week's debits by merchant, largest first
  upcoming: { label: string; date: string; amountCents: number }[]; // fixed costs in the next 7 days
  balanceCents: number | null;
  housekeeping: { needsReviewTx: number; needsReviewReceipts: number; firstReceiptId: number | null; candidates: number; wishesToDecide: number };
}
export interface ReviewFigures {
  variableThisWeekCents: number;
  weeklyShareCents: number;
  top3: { name: string; cents: number }[];
  upcoming: ReviewInput['upcoming'];
  balanceAfterCents: number | null;
  cleanup: { kind: 'tx' | 'receipts' | 'candidates' | 'wishes'; count: number; link: string }[];
}

export function buildWeeklyReview(i: ReviewInput): ReviewFigures {
  const h = i.housekeeping;
  const cleanup: ReviewFigures['cleanup'] = [
    { kind: 'tx' as const, count: h.needsReviewTx, link: '/transactions?review=1' },
    { kind: 'receipts' as const, count: h.needsReviewReceipts, link: h.firstReceiptId != null ? `/scan/review/${h.firstReceiptId}` : '/scan' },
    { kind: 'candidates' as const, count: h.candidates, link: '/plan/confirm' },
    { kind: 'wishes' as const, count: h.wishesToDecide, link: '/plan/wishlist' },
  ].filter((c) => c.count > 0);
  return {
    variableThisWeekCents: i.variableThisWeekCents,
    weeklyShareCents: i.cycleDays > 0 ? Math.round((i.limitsCents * 7) / i.cycleDays) : 0,
    top3: i.topMerchants.slice(0, 3),
    upcoming: i.upcoming,
    balanceAfterCents: i.balanceCents == null ? null : i.balanceCents - i.upcoming.reduce((a, u) => a + u.amountCents, 0),
    cleanup,
  };
}

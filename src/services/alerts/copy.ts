import { t, tr } from '@/i18n';
import * as c from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay, rawDayMonth } from '@/lib/dates';
import { displayNameFor } from '@/integrations/mail/senders';
import type { Lang } from '@/state/session';
import type { AlertKind, AlertPayload } from './types';

export interface AlertCopy { title: string; body: string; action: string | null }

const eur = (v: unknown) => formatCents(Math.abs(Number(v ?? 0)), { whole: true });
const eurExact = (v: unknown) => formatCents(Math.abs(Number(v ?? 0)));
// Whole euros when there are no cents ("€ 12 → € 13,99", the prototype's Netflix row).
const eurShort = (v: unknown) => (Number(v ?? 0) % 100 === 0 ? eur(v) : eurExact(v));
const str = (v: unknown) => String(v ?? '');
const num = (v: unknown) => Number(v ?? 0);
const dayNl = (iso: unknown) => formatDay(str(iso), 'nl');

// Te doen (spec §4.5): the title as the "Te doen" screen shows it (an empty one is named after the sender), the
// appointment's Amsterdam day and time from tasks.starts_at ('YYYY-MM-DDTHH:mm').
const taskTitleOf = (p: AlertPayload, lang: Lang) => c.taskTitle(str(p.title), displayNameFor(str(p.sender)), lang);
const taskCopy = (kind: 'task_urgent' | 'appointment_soon', p: AlertPayload, lang: Lang): AlertCopy => {
  const title = taskTitleOf(p, lang);
  const startsAt = typeof p.startsAt === 'string' && p.startsAt.length >= 16 ? p.startsAt : null;
  const onlyDay = typeof p.dueAt === 'string' && p.dueAt.length === 10 ? p.dueAt : null; // review B5: no time known
  const body = c.fromMailOf(displayNameFor(str(p.sender)), lang);
  if (p.kind === 'appointment' && !startsAt && onlyDay) {
    const on = `${c.weekdayOf(onlyDay, 'nl')} ${rawDayMonth(onlyDay)}`;
    return { title: kind === 'appointment_soon' ? c.appointmentTomorrowDay(title, lang) : c.appointmentOnDay(on, title, lang), body, action: null };
  }
  if (p.kind !== 'appointment' || !startsAt) return { title: c.todoToday(title, lang), body, action: null };
  const day = startsAt.slice(0, 10);
  const time = startsAt.slice(11, 16);
  return {
    title: kind === 'appointment_soon' ? c.appointmentTomorrow(title, time, lang) : c.appointmentOn(`${c.weekdayOf(day, 'nl')} ${rawDayMonth(day)}`, title, time, lang),
    body,
    action: null,
  };
};

/**
 * Title, body and action of one alert, in the app's language (Phase 6a Task 3). The notification and the inbox
 * row show the same copy. §10 of kompas-ui-spec.md fixes the nine notification designs; the inbox-only kinds
 * follow §5.48 and the phone spec's tone rules (§12.3: facts and the owner's own targets, no exclamation marks).
 */
const narrationIn = (p: AlertPayload, lang: Lang): string | null => {
  const n = p[`narration_${lang}`];
  return typeof n === 'string' && n ? n : null;
};

export function alertCopy(kind: AlertKind, p: AlertPayload, lang: Lang): AlertCopy {
  const none = { action: null };
  switch (kind) {
    case 'daily_allowance':
      return { title: c.allowanceToday(formatCents(num(p.perDayEuros) * 100, { whole: true }), lang), body: c.daysToPayday(num(p.daysLeft), !!p.fixedCovered, lang), ...none };
    case 'commitment_due':
      return { title: c.commitmentOn(str(p.label), eur(p.amountCents), c.weekdayOf(str(p.dueDate), 'nl'), lang), body: c.balanceAfterFixed(eur(p.balanceAfterCents), lang), ...none };
    case 'commitment_risk':
      return { title: c.commitmentAtRisk(str(p.label), lang), body: c.shortOn(c.weekdayOf(str(p.dueDate), 'nl'), eur(p.shortCents), lang), action: t('open', lang) };
    case 'payday_save':
      return { title: t('salaris-verwacht-vandaag', lang), body: c.setAsideFor(eur(p.saveCents), str(p.goal), lang), action: t('open-abn-amro', lang) };
    case 'savings_not_moved':
      return { title: t('sparen-niet-gezien-deze-periode', lang), body: c.savingsExpectedAfter(eur(p.saveCents), str(p.goal), dayNl(p.since), lang), ...none };
    case 'income_missing':
      return { title: t('salaris-nog-niet-ontvangen', lang), body: c.incomeExpectedOn(eur(p.expectedCents), num(p.expectedDay), lang), ...none };
    case 'pace_warn':
      return { title: c.aheadOfPace(str(p.label), lang), body: c.spentOf(eur(p.spentCents), eur(p.limitCents), lang), ...none };
    case 'over_budget':
      return { title: c.overBudget(str(p.label), lang), body: c.spentOf(eur(p.spentCents), eur(p.limitCents), lang), ...none };
    case 'leak_summary':
      return { title: c.leakAlertTitle(str(p.label ?? p.name), eur(p.totalCents), lang), body: c.leakAlertBody(num(p.count), eur(p.medianCents), lang), ...none };
    case 'new_recurring':
      return { title: c.newFixedCost(str(p.label), eur(p.amountCents), lang), body: c.seenTimesLast(num(p.seen), dayNl(p.lastDate), lang), ...none };
    case 'commitment_missing':
      return { title: c.notSeen(str(p.label), eur(p.amountCents), lang), body: c.expectedOnDay(dayNl(p.expectedDate), lang), ...none };
    case 'unusual_transaction':
      return { title: c.amountAt(str(p.label), eur(p.amountCents), lang), body: c.twiceYourMedian(eur(p.medianCents), lang), ...none };
    case 'large_transaction':
      return { title: c.largeExpense(str(p.label), eur(p.amountCents), lang), body: t('geen-vaste-last-controleer-de-categorie', lang), ...none };
    case 'wish_decide':
      return { title: c.wishDecideNow(str(p.label), eur(p.amountCents), lang), body: c.fitsDailyBudget(formatCents(num(p.perDayEuros) * 100, { whole: true }), !!p.fits, lang), action: t('beslissen', lang) };
    case 'weekly_review':
      return { title: t('weekoverzicht-klaar', lang), body: c.reviewTodo(num(p.minutes) || 2, num(p.todo), lang), action: t('open', lang) };
    case 'contract_expiring':
      return { title: c.contractEndsOn(str(p.kind), str(p.label), dayNl(p.endDate), lang), body: c.noticeUntilCompare(dayNl(p.deadline), lang), ...none };
    case 'liability_due':
      return { title: c.liabilityOn(str(p.label), eurExact(p.amountCents), dayNl(p.date), lang), body: c.balanceShortForInstalment(lang), ...none };
    case 'calendar_upcoming':
      return { title: c.upcomingNotCovered(str(p.label), num(p.days), lang), body: c.amountExpected(eur(p.amountCents), lang), ...none };
    case 'bank_session_expiring':
      return { title: p.expired ? t('bankkoppeling-verlopen', lang) : c.bankExpiresIn(num(p.days), lang), body: t('vernieuw-je-toestemming-in-instellingen', lang), action: t('vernieuwen', lang) };
    case 'receipt_needs_review':
      return { title: c.receiptToCheck(str(p.merchant) || t('bon', 'nl'), lang), body: t('controleer-de-artikelen-en-het-totaal', lang), ...none };
    case 'receipt_source_failing':
      return { title: c.sourceFailing(str(p.source), lang), body: t('drie-keer-mislukt-log-opnieuw-in-of-scan-de-bon', lang), ...none };
    case 'cycle_summary':
      // Deferred item 3: the closed period's narration in this language once the model wrote it, else the totals.
      return { title: c.cycleClosed(dayNl(p.start), dayNl(p.end), lang), body: narrationIn(p, lang) ?? c.cycleTotals(eur(p.incomeCents), eur(p.spentCents), eur(p.savedCents), lang), ...none };
    case 'stale_data':
      return { title: c.notUpdatedDays(num(p.days), lang), body: t('open-de-app-om-je-transacties-op-te-halen', lang), ...none };
    case 'purchase_pending_stale':
      return { title: c.purchaseNotSeen(str(p.merchant), eur(p.cents), lang), body: t('betaald-met-cadeaukaart-of-contant-anders-verval', lang), ...none };
    case 'commitment_amount_changed':
      return { title: c.amountChanged(str(p.label), eurShort(p.fromCents), eurShort(p.toCents), lang), body: t('nieuwe-factuur-via-e-mail-vaste-last-bijgewerkt', lang), ...none };
    case 'refund_received':
      return { title: c.refundedAmount(str(p.merchant), eurExact(p.cents), lang), body: c.settledAgainst(dayNl(p.purchasedAt), lang), ...none };
    case 'mail_account_expired':
      return { title: t('e-mailkoppeling-verlopen', lang), body: t('vernieuw-je-toestemming-in-instellingen', lang), action: t('vernieuwen', lang) };
    case 'task_urgent':
    case 'appointment_soon':
      return taskCopy(kind, p, lang);
    case 'paylater_question':
      // Answered in the Inbox row itself (Yes / No, useInbox's actions), so no notification action.
      return { title: c.isPayLater(str(p.payee), lang), body: t('dan-komen-de-betalingen-onder-openstaand', lang), ...none };
    case 'valid_until':
    case 'decide_after':
      return { title: tr(kind, lang), body: '', ...none };
  }
}

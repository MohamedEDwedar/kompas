import { t, tr, trStored } from '@/i18n';
import * as c from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay, rawDayMonth } from '@/lib/dates';
import { displayNameFor } from '@/integrations/mail/senders';
import type { Lang } from '@/state/session';
import type { AlertKind, AlertPayload } from './types';

export interface AlertCopy { title: string; body: string; action: string | null }

const eur = (v: unknown, lang: Lang) => formatCents(Math.abs(Number(v ?? 0)), { lang, whole: true });
const eurExact = (v: unknown, lang: Lang) => formatCents(Math.abs(Number(v ?? 0)), { lang });
// Whole euros when there are no cents ("€ 12 → € 13,99", the prototype's Netflix row).
const eurShort = (v: unknown, lang: Lang) => (Number(v ?? 0) % 100 === 0 ? eur(v, lang) : eurExact(v, lang));
const str = (v: unknown) => String(v ?? '');
const num = (v: unknown) => Number(v ?? 0);
const dayNl = (iso: unknown) => formatDay(str(iso), 'en');

// Te doen (spec §4.5): the title as the "Te doen" screen shows it (an empty one is named after the sender), the
// appointment's Amsterdam day and time from tasks.starts_at ('YYYY-MM-DDTHH:mm').
const taskTitleOf = (p: AlertPayload, lang: Lang) => c.taskTitle(str(p.title), displayNameFor(str(p.sender)), lang);
const taskCopy = (kind: 'task_urgent' | 'appointment_soon', p: AlertPayload, lang: Lang): AlertCopy => {
  const title = taskTitleOf(p, lang);
  const startsAt = typeof p.startsAt === 'string' && p.startsAt.length >= 16 ? p.startsAt : null;
  const onlyDay = typeof p.dueAt === 'string' && p.dueAt.length === 10 ? p.dueAt : null; // review B5: no time known
  const body = c.fromMailOf(displayNameFor(str(p.sender)), lang);
  if (p.kind === 'appointment' && !startsAt && onlyDay) {
    const on = `${c.weekdayOf(onlyDay, 'en')} ${rawDayMonth(onlyDay)}`;
    return { title: kind === 'appointment_soon' ? c.appointmentTomorrowDay(title, lang) : c.appointmentOnDay(on, title, lang), body, action: null };
  }
  if (p.kind !== 'appointment' || !startsAt) return { title: c.todoToday(title, lang), body, action: null };
  const day = startsAt.slice(0, 10);
  const time = startsAt.slice(11, 16);
  return {
    title: kind === 'appointment_soon' ? c.appointmentTomorrow(title, time, lang) : c.appointmentOn(`${c.weekdayOf(day, 'en')} ${rawDayMonth(day)}`, title, time, lang),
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
      return { title: c.allowanceToday(formatCents(num(p.perDayEuros) * 100, { lang, whole: true }), lang), body: c.daysToPayday(num(p.daysLeft), !!p.fixedCovered, lang), ...none };
    case 'commitment_due':
      return { title: c.commitmentOn(str(p.label), eur(p.amountCents, lang), c.weekdayOf(str(p.dueDate), 'en'), lang), body: c.balanceAfterFixed(eur(p.balanceAfterCents, lang), lang), ...none };
    case 'commitment_risk':
      return { title: c.commitmentAtRisk(str(p.label), lang), body: c.shortOn(c.weekdayOf(str(p.dueDate), 'en'), eur(p.shortCents, lang), lang), action: t('open', lang) };
    case 'payday_save':
      return { title: t('income-expected-today', lang), body: c.setAsideFor(eur(p.saveCents, lang), str(p.goal), lang), action: t('open-abn-amro', lang) };
    case 'savings_not_moved':
      return { title: t('savings-not-seen-this-period', lang), body: c.savingsExpectedAfter(eur(p.saveCents, lang), str(p.goal), dayNl(p.since), lang), ...none };
    case 'income_missing':
      return { title: t('income-not-received-yet', lang), body: c.incomeExpectedOn(eur(p.expectedCents, lang), num(p.expectedDay), lang), ...none };
    case 'pace_warn':
      return { title: c.aheadOfPace(str(p.label), lang), body: c.spentOf(eur(p.spentCents, lang), eur(p.limitCents, lang), lang), ...none };
    case 'over_budget':
      return { title: c.overBudget(str(p.label), lang), body: c.spentOf(eur(p.spentCents, lang), eur(p.limitCents, lang), lang), ...none };
    case 'budget_alert':
      return { title: c.budgetAt(str(p.label), num(p.percent), lang), body: c.spentOf(eur(p.spentCents, lang), eur(p.limitCents, lang), lang), ...none };
    case 'leak_summary':
      return { title: c.leakAlertTitle(str(p.label ?? p.name), eur(p.totalCents, lang), lang), body: c.leakAlertBody(num(p.count), eur(p.medianCents, lang), lang), ...none };
    case 'new_recurring':
      return { title: c.addedToPlan(str(p.label), eurShort(p.amountCents, lang), lang), body: c.seenTimesLast(num(p.seen), dayNl(p.lastDate), lang), ...none };
    case 'commitment_missing':
      // A row stored before C10 has no pair and no buttons: it keeps the statement it was raised with.
      if (p.pair) return { title: c.didNotComeThrough(str(p.label), lang), body: t('cancelled-2', lang), ...none };
      return { title: c.notSeen(str(p.label), eur(p.amountCents, lang), lang), body: c.expectedOnDay(dayNl(p.expectedDate), lang), ...none };
    case 'unusual_transaction':
      return { title: c.amountAt(str(p.label), eur(p.amountCents, lang), lang), body: c.twiceYourMedian(eur(p.medianCents, lang), lang), ...none };
    case 'large_transaction':
      return { title: c.largeExpense(str(p.label), eur(p.amountCents, lang), lang), body: t('not-a-fixed-cost-check-the-category', lang), ...none };
    case 'wish_decide':
      return { title: c.wishDecideNow(str(p.label), eur(p.amountCents, lang), lang), body: c.fitsDailyBudget(formatCents(num(p.perDayEuros) * 100, { lang, whole: true }), !!p.fits, lang), action: t('decide', lang) };
    case 'weekly_review':
      return { title: t('weekly-look-ahead-ready', lang), body: c.reviewTodo(num(p.minutes) || 2, num(p.todo), lang), action: t('open', lang) };
    case 'contract_expiring':
      return { title: c.contractEndsOn(str(p.kind), str(p.label), dayNl(p.endDate), lang), body: c.noticeUntilCompare(dayNl(p.deadline), lang), ...none };
    case 'liability_due':
      return { title: c.liabilityOn(str(p.label), eurExact(p.amountCents, lang), dayNl(p.date), lang), body: c.balanceShortForInstalment(lang), ...none };
    case 'calendar_upcoming':
      return { title: c.commitmentOn(str(p.label), eur(p.amountCents, lang), dayNl(p.date), lang), body: c.amountExpected(eur(p.amountCents, lang), lang), ...none };
    case 'bank_session_expiring':
      return { title: p.expired ? t('bank-connection-expired', lang) : c.bankExpiresIn(num(p.days), lang), body: t('renew-your-consent-in-settings', lang), action: t('renew', lang) };
    case 'receipt_source_failing':
      return { title: c.sourceFailing(str(p.source), lang), body: t('failed-three-times-log-in-again-or-scan-the-rece', lang), ...none };
    case 'cycle_summary':
      // Deferred item 3: the closed period's narration in this language once the model wrote it, else the totals.
      return { title: c.cycleClosed(dayNl(p.start), dayNl(p.end), lang), body: narrationIn(p, lang) ?? c.cycleTotals(eur(p.incomeCents, lang), eur(p.spentCents, lang), eur(p.savedCents, lang), lang), ...none };
    case 'stale_data':
      return { title: c.notUpdatedDays(num(p.days), lang), body: t('open-the-app-to-fetch-your-transactions', lang), ...none };
    case 'purchase_pending_stale':
      return { title: c.purchaseNotSeen(str(p.merchant), eur(p.cents, lang), lang), body: t('paid-with-a-gift-card-or-cash-otherwise-the-rece', lang), ...none };
    case 'commitment_price_rise':
      return { title: c.priceRose(str(p.label), eurShort(p.fromCents, lang), eurShort(p.toCents, lang), lang), body: t('update-the-fixed-cost-to-the-new-amount', lang), ...none };
    case 'commitment_amount_changed':
      return { title: c.amountChanged(str(p.label), eurShort(p.fromCents, lang), eurShort(p.toCents, lang), lang), body: t('new-invoice-via-e-mail-fixed-cost-updated', lang), ...none };
    case 'refund_received':
      return { title: c.refundedAmount(str(p.merchant), eurExact(p.cents, lang), lang), body: c.settledAgainst(dayNl(p.purchasedAt), lang), ...none };
    case 'mail_account_expired':
      return { title: t('e-mail-connection-expired', lang), body: t('renew-your-consent-in-settings', lang), action: t('renew', lang) };
    case 'task_urgent':
    case 'appointment_soon':
      return taskCopy(kind, p, lang);
    case 'agenda_alert': {
      // Title: the item as the owner typed or read it. Body: when and where, never the notes.
      const startsAt = typeof p.startsAt === 'string' && p.startsAt.length >= 16 ? p.startsAt : null;
      const day = startsAt?.slice(0, 10) ?? (typeof p.dueAt === 'string' ? p.dueAt : null);
      const time = startsAt?.slice(11, 16) ?? (typeof p.dueTime === 'string' ? p.dueTime : null);
      // The patterns know `<Weekday> <d> <Mon> <time>` and `on <d> <Mon>`, not `on <Weekday> <d> <Mon>`.
      const when = !day ? null : time ? c.taskWhen(`${c.weekdayOf(day, 'en')} ${rawDayMonth(day)}`, time, lang) : c.taskOn(rawDayMonth(day), lang);
      return { title: taskTitleOf(p, lang), body: c.taskMeta([when, typeof p.place === 'string' ? p.place : null]), ...none };
    }
    case 'paylater_question':
      // Answered in the Inbox row itself (Yes / No, useInbox's actions), so no notification action.
      return { title: c.isPayLater(str(p.payee), lang), body: t('if-so-its-payments-go-under-outstanding', lang), ...none };
    // Jev everywhere: the other Inbox questions, answered in the row like the pay-later one.
    case 'invoice_match_question':
      return { title: c.invoiceBelongsTo(eurShort(p.toCents, lang), str(p.label), lang), body: c.fromMailOf(str(p.sender), lang), ...none };
    case 'payment_method_question':
      return { title: c.howDidYouPay(str(p.shop), eurShort(p.cents, lang), lang), body: t('if-not-yet-paid-it-goes-under-outstanding', lang), ...none };
    case 'refund_match_question':
      return { title: c.refundBelongsTo(eurShort(p.cents, lang), str(p.shop), dayNl(p.purchasedAt), lang), body: t('if-so-it-is-offset-against-that-receipt', lang), ...none };
    case 'wish_match_question':
      return { title: c.paymentIsYourWish(str(p.payee), str(p.wish), lang), body: t('if-so-the-wish-is-marked-as-bought', lang), ...none };
    // Household sharing: a shared cost whose contract is over (src/data/repos/sharedCosts.ts).
    case 'share_ended': {
      // Why it ended: `reason` is a NoDebt of sharing/debt.ts (what a joint account pays is nobody's); without one its bills came and were not paid.
      const why = p.reason === 'joint' ? tr('Paid from the joint account', lang) : t(p.cadence === 'monthly' ? 'it-was-not-paid-for-two-months' : 'it-was-not-paid-when-it-was-due', lang);
      return { title: c.noLongerShared(str(p.label), lang), body: why, ...none };
    }
    case 'share_again_question':
      return { title: c.paidAgain(str(p.label), dayNl(p.day), lang), body: t('share-it-again-from-that-bill-on', lang), ...none };
    case 'share_end_question':
      return { title: c.hasItEnded(str(p.label), lang), body: t('it-is-still-shared', lang), ...none };
    // Two members shared the same cost before they heard of each other (src/data/repos/twinCosts.ts). `mine`: what I call it, when that is another name than theirs; `out`: it left my plan too.
    case 'share_twice_question':
      return { title: c.sharesAlready(str(p.name), str(p.label), lang), body: c.areTheyTwo({ mine: p.mine ? str(p.mine) : undefined, out: p.out === true }, lang), ...none };
    // Settling up (src/sharing/settleUp.ts), in the words of the card on Plan → Shared. `owed`: another amount than was owed came in; `or`: a second member it can be from.
    case 'settle_question': {
      const name = str(p.name), other = p.owed != null, from = p.from ? str(p.from) : undefined;
      const title = other ? c.cameInOwed(eurExact(p.cents, lang), name, eurExact(p.owed, lang), lang) : c.creditCameIn(eurExact(p.cents, lang), dayNl(p.day), lang);
      return { title, body: c.payerAnd(from, other ? t('is-this-to-settle-up', lang) : c.isThisFrom(name, p.or ? str(p.or) : undefined, lang)), ...none };
    }
    case 'settle_recorded':
      return { title: c.recordedAsSettled(eurExact(p.cents, lang), str(p.name), lang), body: t('it-came-from-the-account-you-confirmed-earlier', lang), ...none };
    case 'valid_until':
    case 'decide_after':
      return { title: trStored(kind, lang), body: '', ...none };
  }
}

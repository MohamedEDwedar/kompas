import { affordAnswer, type AffordReady, type AffordResult, type HeldBack, type Shortage } from '@/engine/afford';
import { t, trStored } from '@/i18n';
import * as c from '@/i18n/compose';
import { addDays } from '@/lib/dateMath';
import { formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import type { Lang } from '@/state/session';

/** A sentence of the answer; `quiet`: how it was worked out, in ink-2 (UI spec 5.12). */
export interface AffordLine { text: string; quiet: boolean }
export interface AffordLineInput {
  lang: Lang;
  /** Today and the day of buying (AffordReady). */
  today: string; day: string;
  /** Splitting by income was asked and an income is missing. */
  fellBack?: boolean;
  /** The thing has a saving plan of its own: what it takes a period. */
  savingCents?: number;
  /** Without what was taken off already (Sheet/WishDecide). */
  brief?: boolean;
}

const NAMES = 3;
/** At most three names, then "+2". */
const named = (labels: readonly string[], lang: Lang) => [...labels.slice(0, NAMES).map((l) => trStored(l, lang)), ...(labels.length > NAMES ? [`+${labels.length - NAMES}`] : [])].join(', ');

/**
 * The sentences under the word. At most two stand in ink: the day it fits, what is left per day or the saving plan, and ONE reason. The accounts being short is
 * said before a saving plan that is in the way, that before the Buffer, and that before the pace (C-41, C-50). Everything else is quiet, in the order of the frames.
 */
export function affordLines(r: AffordResult, o: AffordLineInput): AffordLine[] {
  const { lang, today } = o, s = r.sum, later = r.period.isLater;
  const exact = (cents: number) => formatCents(cents, { lang });
  const down = (cents: number) => formatCents(Math.floor(cents / 100) * 100, { lang, whole: true });
  const up = (cents: number) => formatCents(Math.ceil(cents / 100) * 100, { lang, whole: true }); // a shortage, the usual amount, the last amount of a plan
  const day = (iso: string) => formatDay(iso, 'en');
  const orToday = (iso: string) => (iso === today ? null : day(iso));

  const shortLine = (x: Shortage) => {
    if (r.plan || o.savingCents) return c.shortIfBought(o.day === today, orToday(x.mostDay), up(x.mostCents), lang); // after "you have it on 1 Jul" the shortage must not read as that of the plan
    if (x.day !== x.mostDay) return c.shortFrom(orToday(x.day), up(x.mostCents), day(x.mostDay), lang);
    return x.day === r.period.end && x.cents === x.mostCents ? c.shortInTheEvening(orToday(x.day), up(x.mostCents), lang) : c.shortOnDay(orToday(x.day), up(x.mostCents), lang);
  };
  const nothingLeft = s.perDayAfterCents < 100;
  const when = later ? 'laterPeriod' : o.day === today ? 'now' : 'thisPeriod';
  const pace = () => {
    if (nothingLeft) return t(when === 'laterPeriod' ? 'if-you-buy-this-nothing-is-left-in-that-period' : when === 'now' ? 'if-you-buy-it-now-nothing-is-left-until-payday' : 'if-you-buy-this-nothing-is-left-until-payday', lang);
    return c.tooLittlePerDay(down(s.perDayAfterCents), up(s.usualPerDayCents), when, lang);
  };
  const then = () => {
    if (nothingLeft) return t(later ? 'then-nothing-is-left-in-that-period' : 'then-nothing-is-left-until-payday', lang);
    if (later) return c.thenPerDayInPeriod(down(s.perDayAfterCents), lang);
    return s.days === 1 ? c.thenForToday(down(s.perDayAfterCents), lang) : c.thenPerDay(down(s.perDayAfterCents), lang);
  };

  if (r.reason === 'income_not_in') return [{ text: t('your-income-for-this-period-is-not-in-yet', lang), quiet: false }];

  const yours = s.thisCents + r.savedCents;
  const beside = [
    ...(r.balance === 'unknown' ? [t('kompas-does-not-know-your-balance-so-it-cannot-s', lang)] : []),
    ...(yours < r.fullCents ? [c.payAtTheTill(exact(r.fullCents), exact(yours), lang)] : []),
    ...(later ? [c.countedFrom(day(r.period.start), lang)] : []),
  ];
  const reasons = [
    ...(r.short ? [shortLine(r.short)] : []),
    ...(o.savingCents && r.answer !== 'yes' ? [c.puttingAsideForThis(down(o.savingCents), lang)] : []),
    ...(r.blockedBy ? [c.puttingAsideFor(down(r.blockedBy.cents), r.blockedBy.name, lang)] : []),
    ...(r.reason === 'buffer_low' ? [t('it-would-take-your-buffer-below-one-month-of-fix', lang)] : []),
    ...(r.budget === 'tight' ? [pace()] : []),
  ];
  const p = r.plan;
  const first = r.answer === 'yes' ? then()
    : r.fitsOn ? c.itFitsOn(day(r.fitsOn), lang)
    : p ? (p.periods === 1 ? c.putAsideOnce(up(p.lastCents), day(p.readyOn), lang) : c.savePerPeriod(down(p.perPeriodCents), day(p.startsOn), day(p.readyOn), lang))
    : r.short && r.budget === 'fits' ? null : t('kompas-found-no-saving-plan-that-fits', lang); // only the accounts are in the way: the reason says it all
  const [second, ...rest] = r.answer === 'yes' ? beside : reasons;

  const held = (x: HeldBack): string[] => {
    if (x.kind === 'shared' && x.name && x.on && x.wholeCents) return [c.billLeavesAccount(x.name, exact(x.wholeCents), day(x.on), exact(x.cents), lang)];
    if (x.kind === 'unseen' && x.name && x.on) return [c.billNotSeen(x.name, day(x.on), lang)];
    if (x.kind === 'owed' && x.name) return [c.youStillOwe(x.name, exact(x.cents), lang)];
    if (x.kind === 'plan' && x.name) return [c.putAsideFor(exact(x.cents), x.name, lang)];
    if (x.kind === 'savings') return [c.yetToSavings(exact(x.cents), lang)];
    return x.kind === 'booked' ? [c.paidAfterBalance(exact(x.cents), lang)] : [];
  };
  const summed = r.budget !== 'fits' || r.answer === 'yes'; // the accounts alone are short: the sum would say yes
  const taken = [...r.takenOff].sort((a, b) => b.amountCents - a.amountCents);
  const quiet = [
    ...rest,
    ...(r.short && r.budget === 'fits' ? [t('left-to-spend-has-room-for-this-but-the-money-is', lang)] : []),
    ...r.heldBack.flatMap(held).slice(0, NAMES),
    ...(r.since ? [(r.since.connected ? c.bankLastUpdated : c.statementEnds)(r.since.account, day(r.since.day), exact(r.since.cents), lang)] : []),
    ...(o.fellBack ? [t('not-every-income-is-known-so-the-price-is-split-', lang)] : []),
    ...(r.answer === 'yes' ? [] : beside),
    ...(p && p.periods > 1 && up(p.lastCents) !== down(p.perPeriodCents) ? [c.lastTimeEnough(up(p.lastCents), lang)] : []),
    ...(r.savedCents > 0 ? [c.putAsideForThis(exact(r.savedCents), lang)] : []),
    ...(!summed ? [] : [s.leftCents < 0 ? c.alreadyBelowZero(exact(-s.leftCents), lang)
      : c.affordSum(exact(s.leftCents), exact(s.thisCents), exact(Math.abs(s.remainingCents)), s.remainingCents < 0 ? null : s.days, lang)]),
    ...(summed && !o.brief && taken.length ? [c.alreadyTakenOff(exact(taken.reduce((sum, x) => sum + x.amountCents, 0)), named(taken.map((x) => x.label), lang), lang)] : []),
    ...(r.laterShort ? [(r.savedCents > 0 ? c.shortOnDay : c.shortEitherWay)(day(r.laterShort.mostDay), up(r.laterShort.mostCents), lang)] : []),
    ...(r.unknown.length ? [c.notCountedUnknown(named(r.unknown, lang), lang)] : []),
    ...r.noBalance.slice(0, NAMES).map((a) => c.balanceNotKnown(a, lang)),
    ...(r.balance === 'known' && r.balanceAsOf == null ? [t('the-day-of-your-balance-is-not-known', lang)] : []),
    ...(!r.since && r.balanceAsOf != null && r.balanceAsOf < addDays(today, -1) ? [c.balanceFrom(day(r.balanceAsOf), lang)] : []),
  ];
  return [...[first, second].flatMap((text) => (text ? [{ text, quiet: false }] : [])), ...quiet.map((text) => ({ text, quiet: true }))];
}

/** What a wish says in Screen/PlanWishlist: the live answer for today, each wish by itself (P-18). Null: there is no answer. */
export function wishStatus(w: { amountCents: number; yourCents: number | null; goalId: number | null }, v: AffordReady, lang: Lang): { text: string; tone: 'fine' | 'tight' | 'ink-2' } | null {
  const saving = v.plans.find((p) => p.id === w.goalId), r = affordAnswer(v, { yourCents: w.yourCents ?? w.amountCents, fullCents: w.amountCents, saving });
  if (!r) return null;
  if (r.answer === 'yes') return { text: t('fits-now', lang), tone: 'fine' };
  if (r.reason === 'income_not_in') return { text: t('your-income-for-this-period-is-not-in-yet', lang), tone: 'ink-2' };
  if (saving && saving.deadline > v.today) return { text: c.savingUntil(formatCents(saving.monthlyCents, { lang, whole: true }), formatDay(saving.deadline, 'en'), lang), tone: 'ink-2' };
  return r.fitsOn ? { text: c.fitsOnDay(formatDay(r.fitsOn, 'en'), lang), tone: 'tight' } : { text: t('not-in-sight-yet', lang), tone: 'ink-2' };
}

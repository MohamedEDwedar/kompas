// The household frames' made-up data (prototype/parts/4d-shopping-sharing-screens.html Screen/PlanWishlist-Shared, PlanSavings-Shared,
// Todo-Shared; the list's markers are in listDetail.ts): Sara and Mohamed, shown only on the `?state=shared` routes so the plain demo
// frames stay as they are. The times are strings as the frames show them.
import type { GoalRow } from '@/data/repos/goals';
import type { GoalsModel } from '@/hooks/useGoals';
import type { WishlistModel } from '@/hooks/useWishlist';
import type { TaskSource } from '@/hooks/useTasks';
import type { LeftPart } from '@/hooks/useToday';
import type { MarkerView } from '@/sharing/markerView';
import type { Marker } from '@/sharing/markers';
import { t, trStored } from '@/i18n';
import { afterBufferNote, decideInDays, ofTargetPct, perMonthOnTrack } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import type { Lang } from '@/state/session';
import { fixture } from './fixture';

const SARA = { name: 'Sara', hue: 'vers' } as const;
const MOHAMED = { name: 'Mohamed', hue: 'brand' } as const;
const mv = (who: { name: string; hue: string }, kind: MarkerView['kind'], time: string): MarkerView => ({ kind, ...who, time });

export function demoSharedWishlist(lang: Lang): WishlistModel {
  const decide = (wishId: number, label: string, amountCents: number) => ({ wishId, label, amountCents, categoryKey: null, createdAt: '2026-09-01' });
  return {
    meta: '', sharedWith: ['Sara'],
    items: [
      { id: 1, label: trStored('Sneakers', lang), amountCents: 8000, status: { text: t('decide-now', lang), tone: 'ink-2' }, decide: decide(1, 'Sneakers', 8000), marker: mv(SARA, 'added', '10:24') },
      { id: 2, label: trStored('Headphones', lang), amountCents: 24900, status: { text: decideInDays(14, true, lang), tone: 'ink-2' }, decide: decide(2, 'Headphones', 24900), marker: mv(MOHAMED, 'changed', '11:02') },
      { id: 3, label: 'Cadeau voor opa', amountCents: 3500, status: { text: decideInDays(3, true, lang), tone: 'ink-2' }, decide: decide(3, 'Cadeau voor opa', 3500), priv: true },
    ],
  };
}

export function demoSharedGoals(lang: Lang): GoalsModel {
  const eur = (c: number) => formatCents(c, { lang, whole: true });
  return {
    sharedWith: ['Sara'], standingOrder: false,
    buffer: { id: 1, label: t('buffer-2', lang), valueText: eur(96000), pct: 32, meta: ofTargetPct(eur(300000), 32, lang), note: perMonthOnTrack(eur(25000), lang), marker: mv(SARA, 'changed', '12 Sep') },
    afterBuffer: [{ id: 2, label: trStored('New laptop', lang), sub: afterBufferNote(eur(140000), lang), valueCents: 0, marker: mv(MOHAMED, 'added', '3 Sep') }],
  };
}

/** Screen/PlanSavings-Empty: a payday and goals, but no booking yet. The database of that state has no goals: the empty Plan hub reads the same one. */
export const DEMO_GOALS: GoalRow[] = fixture.goals!.map((g) => ({
  id: g.id!, label: g.label, targetCents: g.targetCents, monthlyContributionCents: g.monthlyContributionCents, deadline: null, savingsAccountShort: 'spaar',
  manualBalanceCents: g.manualBalanceCents ?? 0, savedCents: g.manualBalanceCents ?? 0, isBuffer: !!g.isBuffer,
}));

/** Screen/StoreDetail-Shared: two purchases Sara shared for the demo's Albert Heijn. */
export function demoStoreHousehold(lang: Lang) {
  return [
    { id: 1, day: formatDay('2026-09-12', lang), amount: formatCents(6742, { lang }), marker: mv(SARA, 'added', '12:40') },
    { id: 2, day: formatDay('2026-09-07', lang), amount: formatCents(1847, { lang }), marker: mv(SARA, 'added', '17:05') },
  ];
}

const at = (iso: string): Marker => ({ shared: true, private: false, kind: 'added', author: 'Sara', hue: 'vers', at: iso, first: null, last: null });
const task = (s: Partial<TaskSource> & Pick<TaskSource, 'id' | 'kind' | 'title' | 'sender'>): TaskSource => ({
  summary: null, startsAt: null, endsAt: null, dueAt: null, place: null, urgency: 0, needsCheck: 0, change: null, mail: null, ...s,
});
/** Todo-Shared: a to-do Sara typed, and an appointment from mail that stays on this phone. */
export const DEMO_SHARED_TASKS: { open: TaskSource[]; done: TaskSource[] } = {
  open: [
    task({ id: 1, kind: 'action', title: 'Verzekering vergelijken', sender: '', dueAt: '2026-09-20', manual: true, marker: at('2026-09-13T07:12:00.000Z') }),
    task({ id: 2, kind: 'appointment', title: 'Tandarts — controle', sender: 'info@tandarts.nl', startsAt: '2026-09-14T10:30', endsAt: '2026-09-14T11:00', mailOnly: true }),
  ],
  done: [],
};

/** Screen/PlanLiabilities-Shared: bol.com is the owner's own shared purchase (Mohamed added it), Zalando is Private. */
export function demoSharedPurchases<T extends { name: string }>(rows: T[]): (T & { receiptId?: number; marker?: MarkerView; priv?: boolean })[] {
  return rows.map((r) => (r.name === 'bol.com' ? { ...r, receiptId: 1, marker: mv(MOHAMED, 'added', '20:41') } : r.name === 'Zalando' ? { ...r, receiptId: 2, priv: true } : r));
}

// The demo's Today fixed-cost split (the prototype's € 680 paid, € 1.150 still due, next Huur on 24 Sep). Demo literal: the
// seeded rows are not tuned to reproduce it, and the real path (engine quantities) is tested on its own rows.
export const DEMO_FIXED_VIEW = { dueCents: 115000, paidCents: 68000, next: { label: 'Huur', date: '2026-09-24', amountCents: 115000 } };

// What the demo sets aside each period (Today's Yearly fixed costs, 165): the reserves of the fixture's three yearly costs. A literal, as the view above.
export const DEMO_SET_ASIDE_CENTS = 16500;

const partsOf = (yearly: boolean): LeftPart[] => fixture.commitments!.filter((c) => (c.cadence === 'yearly') === yearly)
  .map((c) => ({ id: c.id!, label: c.label, cents: yearly ? c.reserveCents! : c.amountCents })).sort((a, b) => b.cents - a.cents);
/** What the demo's 1.830 and 165 are made of, the largest first (sh-explain). */
export const DEMO_LEFT_PARTS = { fixedParts: partsOf(false), yearlyParts: partsOf(true) };

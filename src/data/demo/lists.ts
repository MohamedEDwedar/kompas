// The shopping list overview's demo (prototype/parts/4d-shopping-sharing-screens.html Screen/Lists): the three open
// lists (day, week, month) and the two finished weeks, with the frame's progress and amounts. The fixture's own lists
// (fixture.ts) serve the data tests; the demo draws the frame.
import type { ListCard } from '@/hooks/useLists';

const card = (id: number, name: string, rhythm: ListCard['rhythm'], startsOn: string, endsOn: string, done: number, total: number, plannedCents: number | null, paidCents: number | null = null, best: ListCard['best'] = null): ListCard =>
  ({ id, name, rhythm, startsOn, endsOn, done, total, plannedCents, paidCents, best });

export const DEMO_LISTS: { current: ListCard[]; history: ListCard[] } = {
  current: [
    card(11, 'Bakker en markt', 'day', '2026-09-13', '2026-09-13', 3, 4, 1180),
    card(1, 'Weekly 14–20 Sep', 'week', '2026-09-14', '2026-09-20', 0, 12, 3493),
    card(12, 'Monthly Sep', 'month', '2026-09-01', '2026-09-30', 5, 9, null, null, { store: 'ah', cents: 7240, estimated: false, until: '2026-09-13T15:42:00.000Z' }),
  ],
  history: [
    card(2, 'Weekly 7–13 Sep', 'week', '2026-09-07', '2026-09-13', 12, 12, 4120, 4310),
    card(3, 'Weekly 31 Aug – 6 Sep', 'week', '2026-08-31', '2026-09-06', 10, 10, 3900, 3985),
  ],
};

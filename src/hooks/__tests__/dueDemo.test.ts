import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { DEMO_DUE_END, demoDueItems } from '@/data/demo/due';
import { fixture } from '@/data/demo/fixture';
import { commitmentOf } from '@/data/repos/engineInputs';
import { commitmentPayments } from '@/engine/agendaPayments';
import { useSession, type Lang } from '@/state/session';
import { testQueryClient, withQueryClient } from '@/test-utils/query';
import { useDue } from '../useDue';

// Plan → Due in the demo: the figures of Screen/PlanDue, -Short and -Empty, worked out by the engine from the frame's balance, daily amounts (rulings T7-h, T7-n; from 24 September on € 29,00, that period's own, C-17), income and the € 250 for savings of the next payday (M-3).
const demo = async (state: string | null, lang: Lang = 'en') => {
  useSession.setState({ demo: true, state, lang });
  const client = testQueryClient();
  const { result, unmount } = await renderHook(() => useDue(), { wrapper: ({ children }: { children: ReactNode }) => withQueryClient(children, client) });
  await waitFor(() => expect(result.current.data).toBeDefined());
  const data = result.current.data!;
  await unmount();
  return data;
};
afterAll(() => useSession.setState({ demo: false, state: null, lang: 'en' }));

test('nine payments with what is left after each, 27 of them due in this period', async () => {
  const m = await demo(null);
  expect(m.rows.map((r) => [r.title, r.dateLabel, r.certaintyLabel, r.amountText, r.leftAfterText])).toEqual([
    ['Odido', '15 Sep', 'Certain', '€27.00', '€1,969.31'],
    ['Rent', '24 Sep', 'Certain', '€1,150.00', '€3,616.23'],
    ['Health insurance', '28 Sep', 'Certain', '€142.00', '€3,358.23'],
    ['Klarna', '28 Sep', 'Certain', '€206.00', '€3,152.23'],
    ['Energy · Eneco', '1 Oct', 'Certain', '€145.00', '€2,920.23'],
    ['Gym', '1 Oct', 'Likely', '€29.00', '€2,891.23'],
    ['Car insurance', '3 Oct', 'Certain', '€68.00', '€2,765.23'],
    ['Klarna', '5 Oct', 'Certain', '€103.00', '€2,604.23'],
    ['Netflix', '6 Oct', 'Certain', '€12.00', '€2,563.23'],
  ]);
  expect(m).toMatchObject({ periodDueCents: 2700, hasBalance: true });
  expect(m.leftCents).toBeUndefined(); // Today's own figure
  expect(m.rows.some((r) => r.short)).toBe(false);
});

test('Dutch names and words', async () => {
  const m = await demo(null, 'nl');
  expect(m.rows.map((r) => r.title)).toEqual(['Odido', 'Huur', 'Zorgverzekering', 'Klarna', 'Energie · Eneco', 'Sportschool', 'Autoverzekering', 'Klarna', 'Netflix']);
  expect([m.rows[0].certaintyLabel, m.rows[5].certaintyLabel, m.rows[0].leftAfterText]).toEqual(['Zeker', 'Waarschijnlijk', '€ 1.969,31']);
});

test('short: the negative Today. Odido leaves 913, every payment after it is short, and the notice deadline has no amount', async () => {
  const m = await demo('short');
  expect(m.rows).toHaveLength(10);
  expect(m.rows[0]).toMatchObject({ leftAfterText: '€913.00', short: false });
  expect(m.rows.slice(1, 9).every((r) => r.short)).toBe(true);
  expect(m.rows[9]).toMatchObject({ kind: 'contract_notice', title: 'Energy · Eneco', dateLabel: '8 Oct', certaintyLabel: 'Certain', amountText: null, leftAfterText: null, short: false });
  expect(m).toMatchObject({ periodDueCents: 2700, leftCents: -8410 });
});

test('empty: no payment', async () => {
  expect(await demo('empty')).toMatchObject({ rows: [], totalCents: 0, periodDueCents: 0 });
});

test('the fixed costs are the demo\'s own up to 6 October, and its explanation adds up the same ones', () => {
  const costs = fixture.commitments!.filter((c) => c.active && c.showInFixed)
    .map((c) => commitmentOf([c.id!, c.label, c.amountCents, c.cadence, c.dueDay ?? null, c.dueMonth ?? null, 'wonen', c.startDate ?? null, c.endDate ?? null, c.noticeDays ?? null, c.reserveCents ?? null, c.detectedJson ?? null, c.merchantKey ?? null, c.reserveSince ?? null]));
  const own = commitmentPayments({ commitments: costs, paidIds: new Set(), cycle: { start: '2026-08-24', end: DEMO_DUE_END }, today: '2026-09-13', to: '2026-10-06' }).filter((p) => p.source === 'fixed_cost');
  const pick = (l: { key: string; label: string; day: string; amountCents: number | null; certain?: boolean }[]) => l.map((p) => [p.key, p.label, p.day, p.amountCents, p.certain]).sort();
  const items = demoDueItems(null);
  expect(pick(items.filter((p) => p.source === 'fixed_cost'))).toEqual(pick(own));
  // The explanation reads these same rows (useExplain): up to the period's end that is Odido alone.
  expect(items.filter((p) => p.day <= DEMO_DUE_END).map(({ source, label, day, amountCents, target }) => ({ source, label, day, amountCents, target })))
    .toEqual([{ source: 'fixed_cost', label: 'Odido', day: '2026-09-15', amountCents: 2700, target: { type: 'commitment', id: 3 } }]);
});

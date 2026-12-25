import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { commitmentPayments } from '@/engine/agendaPayments';
import type { CommitmentRow } from '@/engine/budget';
import { dueList } from '@/engine/due';
import { useSession } from '@/state/session';
import { monthly } from '@/test-utils/cycleInputs';
import { testQueryClient, withQueryClient } from '@/test-utils/query';
import { buildDue, useDue } from '../useDue';

const items = (commitments: CommitmentRow[], balanceNowCents: number | null, perDayCents: number) => dueList({
  payments: commitmentPayments({ commitments, paidIds: new Set(), cycle: { start: '2026-08-24', end: '2026-09-23' }, today: '2026-09-13', to: '2026-11-12' }),
  today: '2026-09-13', incomes: [], balanceNowCents, perDayCents,
});

test('rows carry the certainty word, the date, the amount and what is left after; totals split this period from the rest', () => {
  const m = buildDue({ items: items([{ ...monthly(1, 'Huur', 100000, 24), certain: true }, { ...monthly(3, 'Netflix', 1200, 6), certain: false }], 181240, 1000), cycleEnd: '2026-09-23', lang: 'en', hasBalance: true });
  // by day: the rent of 24 Sep, then Netflix on 6 Oct; a stored Dutch label is shown in the language
  expect(m.rows[0]).toMatchObject({ kind: 'fixed_cost', id: 'pay:fixed_cost:1:2026-09-24', title: 'Rent', dateLabel: '24 Sep', certainty: 'certain', certaintyLabel: 'Certain', short: false, target: { type: 'commitment', id: 1 } });
  expect(m.rows[1]).toMatchObject({ title: 'Netflix', certainty: 'likely', certaintyLabel: 'Likely' });
  expect(m.rows[0].amountText).toContain('1,000');
  expect(m.totalCents).toBe(2 * (100000 + 1200));
  expect(m.periodDueCents).toBe(0);
  expect(m.hasBalance).toBe(true);
});

test('this period\'s total holds what falls before the period ends; left after is formatted', () => {
  const m = buildDue({ items: items([{ ...monthly(1, 'Huur', 100000, 20), certain: true }], 181240, 1000), cycleEnd: '2026-09-23', lang: 'en', hasBalance: true });
  expect(m.periodDueCents).toBe(100000); // the 20th falls in this period, October's does not
  expect(m.rows[0].leftAfterText).toContain('742'); // 1812,40 − 1000 − 7 days × 10
});

test('without a balance there is no left-after text; a notice has no amount', () => {
  const m = buildDue({ items: items([{ ...monthly(2, 'Sport', 2900, 1), endDate: '2026-10-15', noticeDays: 30, certain: true }], null, 0), cycleEnd: '2026-09-23', lang: 'en', hasBalance: false });
  expect(m.rows[0]).toMatchObject({ kind: 'contract_notice', amountText: null, leftAfterText: null });
  expect(m.hasBalance).toBe(false);
});

test('the query is keyed by the Amsterdam day, so the list is not stale after midnight', async () => {
  useSession.setState({ demo: true, state: null, lang: 'en' });
  const client = testQueryClient();
  await renderHook(() => useDue(), { wrapper: ({ children }: { children: ReactNode }) => withQueryClient(children, client) });
  const [q] = client.getQueryCache().getAll();
  expect(q.queryKey).toEqual(['due', true, null, 'en', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)]);
});

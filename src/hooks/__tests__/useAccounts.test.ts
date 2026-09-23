import { orderAccountRows } from '../useAccounts';
import type { AccountRow } from '@/data/repos/accounts';

// Fix round 1, item 1: listAccounts() orders by id (1=ABN betaal, 2=ABN spaar/savings, 3=bunq), which
// put the excluded savings account in the middle — the visual gate passed anyway (its row is the same
// height/shape as bunq's, so the pixel-ratio diff stayed under threshold despite the wrong order; see
// task-8-fix-1-report.md). orderAccountRows must put every in-budget account first, excluded ones last,
// each group by id — matching prototype/parts/5b-extra-sheets.html's ABN betaal, bunq, ABN spaar order.
const account = (o: Partial<AccountRow> & { id: number }): AccountRow => ({
  name: '', short: '', ibanMasked: '', role: 'current', inBudget: true, balanceCents: 0, balanceAsOf: null, ...o,
});

test('orders in-budget accounts first (by id), excluded ones last (by id)', () => {
  const accounts = [
    account({ id: 1, name: 'ABN betaal', role: 'current', inBudget: true }),
    account({ id: 2, name: 'ABN spaar', role: 'savings', inBudget: false }),
    account({ id: 3, name: 'bunq', role: 'current', inBudget: true }),
  ];
  const rows = orderAccountRows(accounts, new Map());
  expect(rows.map((r) => r.name)).toEqual(['ABN betaal', 'bunq', 'ABN spaar']);
});

test('preserves id order within each group', () => {
  const accounts = [
    account({ id: 5, name: 'excluded-later', inBudget: false }),
    account({ id: 2, name: 'in-budget-first', inBudget: true }),
    account({ id: 1, name: 'excluded-earlier', inBudget: false }),
    account({ id: 4, name: 'in-budget-second', inBudget: true }),
  ];
  const rows = orderAccountRows(accounts, new Map());
  expect(rows.map((r) => r.name)).toEqual(['in-budget-first', 'in-budget-second', 'excluded-earlier', 'excluded-later']);
});

test('attaches the goal label by account id', () => {
  const accounts = [account({ id: 2, role: 'savings', inBudget: false })];
  const rows = orderAccountRows(accounts, new Map([[2, 'Buffer']]));
  expect(rows[0].goalLabel).toBe('Buffer');
});

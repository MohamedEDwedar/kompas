import { applyShares, type SplitLine } from '../yourShare';
import type { CommitmentRow } from '@/engine/budget';
import type { Cycle } from '@/engine/cycle';

const OCT = { start: '2026-09-24', end: '2026-10-23', days: 30, elapsed: 10, left: 20 } as unknown as Cycle;
const rent: CommitmentRow = { id: 7, label: 'Rent', amountCents: 120000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen' };
const line = (o: Partial<SplitLine> = {}): SplitLine => ({ shareId: 'L1', payerId: 'a', label: 'Rent', amountCents: 120000, since: '2026-09-01', mode: 'equal', cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen', attachedId: 7, ...o });
const members = [{ id: 'a', splitIncomeCents: 300000 }, { id: 'b', splitIncomeCents: 100000 }];

test('the owner keeps the commitment, its amount becomes the share', () => {
  const r = applyShares([rent], [line()], members, 'a', OCT, {});
  expect(r.commitments).toEqual([{ ...rent, amountCents: 60000 }]);
  expect(r.labelled).toEqual([expect.objectContaining({ shareId: 'L1', commitmentId: 7, yourShareCents: 60000, fellBack: false })]);
});

test('a member gets a synthetic line: negative id, the line cadence and due day, worth the share', () => {
  const r = applyShares([], [line({ attachedId: null })], members, 'b', OCT, {});
  expect(r.commitments).toEqual([{ id: -1, label: 'Rent', amountCents: 60000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen' }]);
});

test('income mode follows the incomes; a missing one falls back to equal and says so', () => {
  expect(applyShares([rent], [line({ mode: 'income' })], members, 'a', OCT, {}).commitments[0].amountCents).toBe(90000);
  const r = applyShares([rent], [line({ mode: 'income' })], [members[0], { id: 'b', splitIncomeCents: null }], 'a', OCT, {});
  expect(r.commitments[0].amountCents).toBe(60000);
  expect(r.labelled[0].fellBack).toBe(true);
});

test('custom percents', () => {
  expect(applyShares([rent], [line({ mode: 'custom', percents: { a: 25, b: 75 } })], members, 'a', OCT, {}).commitments[0].amountCents).toBe(30000);
});

test('an occurrence before since is unchanged; a missing, inactive or unusable line changes nothing', () => {
  expect(applyShares([rent], [line({ since: '2026-10-02' })], members, 'a', OCT, {}).commitments).toEqual([rent]); // 1 Oct is before 2 Oct
  expect(applyShares([rent], [line({ since: '2026-10-02', attachedId: null })], members, 'b', OCT, {}).commitments).toEqual([rent]);
  expect(applyShares([], [line()], members, 'a', OCT, {}).commitments).toEqual([]); // the commitment is not active
  expect(applyShares([rent], [line({ payerId: 'gone' })], members, 'a', OCT, {}).commitments).toEqual([rent]);
});

test('a settle from the member to the payer that covers the share marks the synthetic id paid; less does not', () => {
  const l = [line({ attachedId: null })];
  expect(applyShares([], l, members, 'b', OCT, { a: 60000 }).paidSyntheticIds).toEqual([-1]);
  expect(applyShares([], l, members, 'b', OCT, { a: 59999 }).paidSyntheticIds).toEqual([]);
  expect(applyShares([], l, members, 'b', OCT, { b: 60000 }).paidSyntheticIds).toEqual([]);
});

test('one settle pays the earliest line first and is not counted twice', () => {
  const l = [line({ shareId: 'L1', attachedId: null, dueDay: 20 }), line({ shareId: 'L2', attachedId: null, dueDay: 5 })];
  expect(applyShares([], l, members, 'b', OCT, { a: 60000 }).paidSyntheticIds).toEqual([-2]); // the 5th is due before the 20th
});

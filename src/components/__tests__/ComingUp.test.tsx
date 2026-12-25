import { fireEvent, render } from '@testing-library/react-native';
import { ComingUp } from '../ComingUp';
import { comingUpRowOf, type ComingUpRow } from '@/hooks/agendaRows';
import { useSession } from '@/state/session';

// Clarity C6, Today's Coming up (prototype data-component ComingUp).
const RENT: ComingUpRow = { key: 'p', title: 'Rent', dateLabel: '24 Sep', time: null, amountText: '€1,150.00', certainty: 'certain', target: { type: 'commitment', id: 1 } };
const DENTIST: ComingUpRow = { key: 't', title: 'Tandarts — controle', dateLabel: '16 Sep', time: '10:30', amountText: null, certainty: null, taskId: 2 };
const onOpen = jest.fn(), onAll = jest.fn();
const show = (rows: ComingUpRow[]) => render(<ComingUp rows={rows} onOpen={onOpen} onAll={onAll} />);
beforeEach(() => { onOpen.mockClear(); onAll.mockClear(); useSession.setState({ lang: 'en' }); });

test('a payment with its day, certainty and amount, an appointment with its day and time; a row opens, All opens the list', async () => {
  const r = await show([RENT, DENTIST]);
  for (const s of ['Coming up', 'Rent', '24 Sep', 'Certain', '€1,150.00', 'Tandarts — controle', '16 Sep · 10:30']) expect(r.getByText(s)).toBeTruthy();
  expect(r.queryByText(/Left after/)).toBeNull();
  await fireEvent.press(r.getByText('Tandarts — controle'));
  await fireEvent.press(r.getByText('Rent'));
  expect(onOpen.mock.calls.map((c) => c[0])).toEqual([DENTIST, RENT]);
  await fireEvent.press(r.getByText('All'));
  expect(onAll).toHaveBeenCalledTimes(1);
});

test('a likely payment says so', async () => {
  const r = await show([{ ...RENT, certainty: 'likely' }]);
  expect(r.getByText('Likely')).toBeTruthy();
  expect(r.queryByText('Certain')).toBeNull();
});

test('nothing ahead: no block', async () => {
  expect((await show([])).toJSON()).toBeNull();
});

test('a calendar reminder has no page, so its row is no button', async () => {
  const r = await show([{ key: 'c', title: 'Tax return', dateLabel: '1 May', time: null, amountText: null, certainty: null, target: { type: 'calendar', id: 3 } }]);
  expect(r.getByText('Tax return')).toBeTruthy();
  expect(r.getAllByRole('button')).toHaveLength(1); // All
  await fireEvent.press(r.getByText('Tax return'));
  expect(onOpen).not.toHaveBeenCalled();
});

test('a notice deadline names itself, as on the Agenda and on Due', async () => {
  const notice = comingUpRowOf({ key: 'n', title: 'Energie', day: '2026-10-08', time: null, amountCents: null, certain: true, target: { type: 'commitment', id: 2 }, sourceKind: 'contract_notice' }, 'en');
  expect(notice.notice).toBe(true);
  expect(comingUpRowOf({ key: 'p', title: 'Energie', day: '2026-10-08', time: null, amountCents: 14500, certain: true, target: { type: 'commitment', id: 2 }, sourceKind: 'fixed_cost' }, 'en').notice).toBeUndefined();
  expect((await show([notice])).getByText('8 Oct · Notice deadline')).toBeTruthy();
});

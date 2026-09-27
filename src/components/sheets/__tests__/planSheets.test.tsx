import type { ReactNode } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { IncomeEdit } from '../IncomeEdit';
import { ProvisionEdit } from '../ProvisionEdit';
import { GoalEdit } from '../GoalEdit';
import { BudgetEdit } from '../BudgetEdit';
import { NibudProfile } from '../NibudProfile';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockSaveIncome = jest.fn(async (_v: unknown) => 1);
const mockSaveProvision = jest.fn(async (_v: unknown) => 1);
const mockSaveGoal = jest.fn(async (_v: unknown) => 1);
const mockSetLimit = jest.fn(async (_v: unknown) => undefined);
const mockSaveProfile = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useSetBudgetLimit: () => ({ mutateAsync: mockSetLimit }),
  useSaveNibudProfile: () => ({ mutateAsync: mockSaveProfile }),
  useSaveIncome: () => ({ mutateAsync: mockSaveIncome }),
  useSaveProvision: () => ({ mutateAsync: mockSaveProvision }),
  useSaveGoal: () => ({ mutateAsync: mockSaveGoal }),
}));
const mockToday = jest.fn((): unknown => ({ data: undefined }));
jest.mock('@/hooks/useToday', () => ({ useToday: () => mockToday() }));

const renderSheet = (node: ReactNode) => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'income' }, toast: null });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('IncomeEdit edits a source: name, day and main income', async () => {
  const edit = { id: 3, label: 'Salaris', amountCents: 330000, cadence: 'monthly' as const, dayOfMonth: 24, month: null, isPrimary: true };
  const { getByDisplayValue, getByText } = await renderSheet(<IncomeEdit edit={edit} />);
  await fireEvent.changeText(getByDisplayValue('Salaris'), 'Salaris Acme');
  await fireEvent.changeText(getByDisplayValue(/^24/), '25');
  await act(async () => { fireEvent.press(getByText('Confirm')); });
  expect(mockSaveIncome).toHaveBeenCalledWith({ id: 3, label: 'Salaris Acme', amountCents: 330000, cadence: 'monthly', dayOfMonth: 25, month: null, makePrimary: true });
  expect(useOverlay.getState().toast?.text).toBe('Saved');
});

test('IncomeEdit without an amount asks for one and stores nothing', async () => {
  const { getByText } = await renderSheet(<IncomeEdit />);
  await act(async () => { fireEvent.press(getByText('Confirm')); });
  expect(mockSaveIncome).not.toHaveBeenCalled();
  expect(getByText('Enter an amount.')).toBeTruthy();
});

test('ProvisionEdit saves the yearly amount; the monthly set-aside follows live', async () => {
  const edit = { id: 5, label: 'APK & onderhoud', annualAmountCents: 40000, nextDue: '2027-04-01' };
  const { getByText } = await renderSheet(<ProvisionEdit edit={edit} />);
  expect(getByText('€ 33,33')).toBeTruthy();
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSaveProvision).toHaveBeenCalledWith({ id: 5, label: 'APK & onderhoud', annualAmountCents: 40000, nextDue: '2027-04-01', kind: 'kosten' });
});

test('GoalEdit saves target, per month and a "juni 2027" deadline as a date', async () => {
  const edit = { id: 9, label: 'Buffer', targetCents: 155000, monthlyContributionCents: 24500, deadline: null, manualBalanceCents: 0 };
  const { getByText, getByDisplayValue, getByTestId } = await renderSheet(<GoalEdit edit={edit} />);
  await fireEvent.changeText(getByDisplayValue('1550,00'), '2000');
  await fireEvent.changeText(getByTestId('goal-deadline-input'), 'juni 2027');
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSaveGoal).toHaveBeenCalledWith({ id: 9, label: 'Buffer', targetCents: 200000, monthlyContributionCents: 24500, deadline: '2027-06-01', manualBalanceCents: 0 });
});

test('a new income added when a payday already exists is not the main income unless switched on', async () => {
  mockToday.mockReturnValue({ data: { payday: 24, explain: null } });
  const { getByText, getByTestId } = await renderSheet(<IncomeEdit />);
  await fireEvent.changeText(getByTestId('income-amount-input'), '120');
  await act(async () => { fireEvent.press(getByText('Confirm')); });
  expect(mockSaveIncome).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 12000, makePrimary: false }));
  mockToday.mockReturnValue({ data: undefined });
});

test('ProvisionEdit starts on the potje\'s stored Soort and saves the one chosen', async () => {
  const edit = { id: 5, label: 'Belastingaangifte', annualAmountCents: 12000, nextDue: '2027-04-01', kind: 'admin' as const };
  const { getByText } = await renderSheet(<ProvisionEdit edit={edit} />);
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSaveProvision).toHaveBeenLastCalledWith(expect.objectContaining({ id: 5, kind: 'admin' }));
  await act(async () => { fireEvent.press(getByText(/^income$/i)); });
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSaveProvision).toHaveBeenLastCalledWith(expect.objectContaining({ id: 5, kind: 'inkomen' }));
});

test('IncomeEdit: a yearly income has a month; other frequencies do not show it', async () => {
  const edit = { id: 4, label: 'Vakantiegeld', amountCents: 250000, cadence: 'yearly' as const, dayOfMonth: 24, month: 5, isPrimary: false };
  const { getByText, queryByText } = await renderSheet(<IncomeEdit edit={edit} />);
  expect(getByText('Month')).toBeTruthy();
  await act(async () => { fireEvent.press(getByText('Dec')); });
  await act(async () => { fireEvent.press(getByText('Confirm')); });
  expect(mockSaveIncome).toHaveBeenCalledWith(expect.objectContaining({ id: 4, cadence: 'yearly', month: 12 }));
  await act(async () => { fireEvent.press(getByText('Monthly')); });
  expect(queryByText('Month')).toBeNull();
});

// §5.11 / §12 item 17: Sheet/BudgetEdit.
test('BudgetEdit shows the Nibud and median line and saves the new limit for that category', async () => {
  const { getByText, getByDisplayValue } = await renderSheet(<BudgetEdit categoryId={2} label="Eating out" referenceCents={6000} medianCents={11000} limitCents={9000} />);
  expect(getByText('Eating out')).toBeTruthy();
  expect(getByText('Nibud € 60 · your median € 110')).toBeTruthy();
  await act(async () => { fireEvent.changeText(getByDisplayValue('90'), '100'); });
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSetLimit).toHaveBeenCalledWith({ categoryId: 2, limitCents: 10000 });
  expect(useOverlay.getState().toast?.text).toBe('Saved');
});

test('BudgetEdit without a Nibud amount shows a dash, and an empty limit is refused', async () => {
  const { getByText, getByDisplayValue } = await renderSheet(<BudgetEdit categoryId={3} label="Delivery" referenceCents={null} medianCents={5800} limitCents={6000} />);
  expect(getByText('Nibud — · your median € 58')).toBeTruthy();
  await act(async () => { fireEvent.changeText(getByDisplayValue('60'), ''); });
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSetLimit).not.toHaveBeenCalled();
  expect(getByText('Enter an amount.')).toBeTruthy();
});

// Decision #7: Sheet/NibudProfile.
test('NibudProfile starts on the stored profile and saves household and income band', async () => {
  const { getByText } = await renderSheet(<NibudProfile household="single" band="2000-2750" />);
  expect(getByText('Nibud profile')).toBeTruthy();
  await act(async () => { fireEvent.press(getByText('Couple')); });
  await act(async () => { fireEvent.press(getByText('€ 2.750–3.500')); });
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSaveProfile).toHaveBeenCalledWith({ household: 'couple', band: '2750-3500' });
});

// Owner report 27 Sep: "I set the payday but the banner stays". A main income saved without a day it can read
// never set the payday, while the sheet said "Saved".
test('a main income without a readable day asks for the day and stores nothing', async () => {
  const { getByText, getByLabelText } = await renderSheet(<IncomeEdit />);
  await fireEvent.changeText(getByLabelText('Amount'), '3300');
  await act(async () => { fireEvent.press(getByText('Confirm')); });
  expect(mockSaveIncome).not.toHaveBeenCalled();
  expect(getByText('Enter the day your salary arrives (1–31).')).toBeTruthy();
});

test.each([['25', 25], ['٢٥', 25], ['de 25e', 25], ['the 25th', 25], ['۲۵', 25]])('the day "%s" is read as %i', async (typed, day) => {
  const { getByText, getByLabelText } = await renderSheet(<IncomeEdit />);
  await fireEvent.changeText(getByLabelText('Amount'), '3300');
  await fireEvent.changeText(getByLabelText('Day'), typed);
  await act(async () => { fireEvent.press(getByText('Confirm')); });
  expect(mockSaveIncome).toHaveBeenCalledWith(expect.objectContaining({ dayOfMonth: day, makePrimary: true }));
});

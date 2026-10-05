import type { ReactNode } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { ContractEdit } from '../ContractEdit';
import { parseEndDate } from '@/lib/parseDay';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { t, trStored } from '@/i18n';

const mockSave = jest.fn(async (_v: unknown) => 1);
const mockDeactivate = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useSaveContract: () => ({ mutateAsync: mockSave }),
  useDeleteContract: () => ({ mutateAsync: mockDeactivate }),
}));
jest.mock('@/hooks/useFixed', () => ({
  useFixed: () => ({ data: { summary: '', groups: [{ categoryKey: 'wonen', title: 'Wonen', rows: [{ id: 7, label: 'Ziggo', amountCents: 5200 }, { id: 8, label: 'Huur', amountCents: 125000 }] }] } }),
}));

const renderSheet = (node: ReactNode) => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'nl', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'contract' }, toast: null });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('end dates: d-m-yyyy, "1 mrt 2027" and yyyy-mm-dd; impossible dates are refused', () => {
  expect(parseEndDate('1-3-2027')).toBe('2027-03-01');
  expect(parseEndDate('1 mrt 2027')).toBe('2027-03-01');
  expect(parseEndDate('15 March 2027')).toBe('2027-03-15');
  expect(parseEndDate('2027-03-01')).toBe('2027-03-01');
  expect(parseEndDate('31-2-2027')).toBeNull();
  expect(parseEndDate('morgen')).toBeNull();
});

test('a new contract saves kind, provider, end date, notice and its linked fixed cost, and shows its reminders', async () => {
  const { getByText, getByTestId } = await renderSheet(<ContractEdit />);
  await fireEvent.press(getByText('Internet'));
  await fireEvent.changeText(getByTestId('contract-provider'), 'Ziggo');
  await fireEvent.changeText(getByTestId('contract-end'), '1-3-2027');
  expect(getByText('Melding 14 dagen vóór de opzegdeadline (30 jan) en op de dag zelf.')).toBeTruthy();
  await fireEvent.press(getByText('Ziggo € 52'));
  await act(async () => { fireEvent.press(getByText('Opslaan')); });
  expect(mockSave).toHaveBeenCalledWith({ label: 'Internet · Ziggo', kind: 'internet', provider: 'Ziggo', commitmentId: 7, endDate: '2027-03-01', noticeDays: 30 });
  expect(useOverlay.getState().toast?.text).toBe('Opgeslagen');
});

test('without a provider or with a date it cannot read, it says so and stores nothing', async () => {
  const { getByText, getByTestId } = await renderSheet(<ContractEdit />);
  await act(async () => { fireEvent.press(getByText('Opslaan')); });
  expect(getByText('Vul een aanbieder in.')).toBeTruthy();
  await fireEvent.changeText(getByTestId('contract-provider'), 'Eneco');
  await fireEvent.changeText(getByTestId('contract-end'), '31-2-2027');
  await act(async () => { fireEvent.press(getByText('Opslaan')); });
  expect(getByText('Vul een datum in als 1-3-2027.')).toBeTruthy();
  expect(mockSave).not.toHaveBeenCalled();
});

test('an existing contract opens with its values and can be removed', async () => {
  const edit = { id: 4, kind: 'energie', provider: 'Eneco', commitmentId: null, endDate: '2027-03-01', noticeDays: 30 };
  const { getByText, getByDisplayValue } = await renderSheet(<ContractEdit edit={edit} />);
  expect(getByDisplayValue('Eneco')).toBeTruthy();
  expect(getByDisplayValue('1-3-2027')).toBeTruthy();
  await act(async () => { fireEvent.press(getByText('Opslaan')); });
  expect(mockSave).toHaveBeenCalledWith({ id: 4, label: 'Energie · Eneco', kind: 'energie', provider: 'Eneco', commitmentId: null, endDate: '2027-03-01', noticeDays: 30 });
  await act(async () => { fireEvent.press(getByText('Verwijderen')); });
  const d = useOverlay.getState().dialog!;
  expect(d.id).toBe('delete-contract');
  expect(mockDeactivate).not.toHaveBeenCalled(); // it asks first
  await act(async () => (d.props as { actions: { onPress: () => void }[] }).actions[1].onPress());
  expect(mockDeactivate).toHaveBeenCalledWith(4);
});

// Review M5 (ruling T3: stored data stays Dutch-compatible): the label is stored as before English first, the kind's Dutch
// label and the provider, whatever language the sheet is shown in; every screen shows it in its own language (trStored).
test.each(['en', 'nl', 'ar'] as const)('the stored label is Dutch in every language (%s)', async (lang) => {
  useSession.setState({ lang });
  const edit = { id: 4, kind: 'anders', provider: 'Gemeente', commitmentId: null, endDate: '2027-03-01', noticeDays: 30 };
  const { getByText } = await renderSheet(<ContractEdit edit={edit} />);
  await act(async () => { fireEvent.press(getByText(t('save', lang))); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ label: 'Anders · Gemeente', kind: 'anders' }));
});
test('the Dutch label reads in each language', () => {
  expect([trStored('Energie · Eneco', 'en'), trStored('Energie · Eneco', 'nl')]).toEqual(['Energy · Eneco', 'Energie · Eneco']);
  expect(trStored('Energie · Eneco', 'ar')).not.toContain('Energie');
});

// English first (Task 5 follow-up): the notice field reads Arabic-Indic and Persian digits (src/lib/parseDay.ts).
test.each([['١٥'], ['۱۵'], ['15']] as const)('typing the notice "%s" stores 15 days', async (typed) => {
  const edit = { id: 4, kind: 'energie', provider: 'Eneco', commitmentId: null, endDate: '2027-03-01', noticeDays: 30 };
  const { getByText, getByTestId } = await renderSheet(<ContractEdit edit={edit} />);
  await fireEvent.changeText(getByTestId('contract-notice'), typed);
  await act(async () => { fireEvent.press(getByText('Opslaan')); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 4, noticeDays: 15 }));
});

test('end dates typed with Arabic-Indic digits are read', () => {
  expect(parseEndDate('١-٣-٢٠٢٧')).toBe('2027-03-01');
  expect(parseEndDate('۱۵-۳-۲۰۲۷')).toBe('2027-03-15');
});

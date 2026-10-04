import { render, fireEvent } from '@testing-library/react-native';
import { PlanContracts } from '../PlanContracts';
import { useContracts, type ContractsModel } from '@/hooks/useContracts';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, canGoBack: () => true }) }));
jest.mock('@/hooks/useContracts', () => ({ useContracts: jest.fn() }));
const mockUseContracts = useContracts as unknown as jest.Mock;
const mockDismiss = jest.fn(async () => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({ useDismissContractSuggestion: () => ({ mutateAsync: mockDismiss }) }));

function model(): ContractsModel {
  return {
    meta: '5 contracten · 1 loopt binnenkort af',
    contracts: [
      { id: 1, label: 'Energie · Eneco', kind: 'energie', kindLabel: 'Energie', amountCents: 14500, endingChip: 'loopt af 1 mrt', meta: '€ 145 per maand · opzegtermijn 30 dagen' },
      { id: 2, label: 'Zorgverzekering · CZ', kind: 'zorg', kindLabel: 'Zorg', amountCents: 14200, endingChip: null, meta: '€ 142 per maand · overstappen 12 nov – 31 dec' },
      { id: 3, label: 'Mobiel · Odido', kind: 'telefoon', kindLabel: 'Telefoon', amountCents: 2700, endingChip: null, meta: '€ 27 per maand · loopt af 15 jan, opzegtermijn 30 dagen' },
      { id: 4, label: 'Internet · Ziggo', kind: 'internet', kindLabel: 'Internet', amountCents: 5200, endingChip: null, meta: '€ 52 per maand · maandelijks opzegbaar' },
      { id: 5, label: 'Autoverzekering · ANWB', kind: 'verzekering', kindLabel: 'Verzekering', amountCents: 6800, endingChip: null, meta: '€ 68 per maand · loopt af 1 jun' },
    ],
    suggestions: [],
  };
}

function renderScreen() {
  useSession.setState({ lang: 'nl' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseContracts.mockReturnValue({ data: model() });
  return render(<PlanContracts />);
}

afterEach(() => {
  useSession.setState({ lang: 'en' });
  mockBack.mockClear();
});

test('renders the title, meta and five rows in the prototype order (prototype/parts/4b-extra-screens.html Screen/PlanContracts)', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen();
  expect(getByTestId('screen-plan-contracts')).toBeTruthy();
  expect(getByText('Contracten')).toBeTruthy();
  expect(getByText('5 contracten · 1 loopt binnenkort af')).toBeTruthy();
  const wanted = ['Energie · Eneco', 'loopt af 1 mrt', 'Zorgverzekering · CZ', 'Mobiel · Odido', 'Internet · Ziggo', 'Autoverzekering · ANWB'];
  const escaped = wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
  expect(getByText('€ 145 per maand · opzegtermijn 30 dagen')).toBeTruthy();
});

test('pressing a row opens the contract sheet', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Zorgverzekering · CZ'));
  expect(useOverlay.getState().sheet?.id).toBe('contract');
});

test('Contract toevoegen opens the contract sheet', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Contract toevoegen'));
  expect(useOverlay.getState().sheet?.id).toBe('contract');
});

test('a suggestion: Add opens the sheet filled in, Not a contract hides it', async () => {
  useSession.setState({ lang: 'en', demo: false });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  const prefill = { kind: 'verzekering', provider: 'Univé', commitmentId: 7 };
  mockUseContracts.mockReturnValue({ data: { ...model(), suggestions: [{ key: 'iban:NL01', question: 'Add a contract for Univé?', meta: 'Insurance · € 23 per month', prefill }] } });
  const { getByText, queryByText } = await render(<PlanContracts />);
  expect(getByText('Suggested')).toBeTruthy();
  expect(getByText('Insurance · € 23 per month')).toBeTruthy();
  await fireEvent.press(getByText('Add'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'contract', props: { prefill } });
  await fireEvent.press(getByText('Not a contract'));
  expect(queryByText('Add a contract for Univé?')).toBeNull();
  expect(mockDismiss).toHaveBeenCalledWith('iban:NL01');
});

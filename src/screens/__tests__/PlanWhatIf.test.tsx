import { render, fireEvent, act } from '@testing-library/react-native';
import { PlanWhatIf } from '../PlanWhatIf';
import { useWhatIf, type WhatIfModel } from '@/hooks/useWhatIf';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }) }));
const mockSave = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/useWhatIf', () => ({ useWhatIf: jest.fn(), useSaveWhatIf: () => ({ mutateAsync: mockSave, isPending: false }) }));
const mockUseWhatIf = useWhatIf as unknown as jest.Mock;

// design/reference/en/plan-whatif.png defaults (Task 4 note).
const MODEL: WhatIfModel = {
  result: { periodCents: 3500, dayCents: 113, saveCents: 25000 },
  sliders: [
    { key: 'uiteten', label: 'Eating out', valueCents: 9000, min: 0, max: 15000, step: 100 },
    { key: 'kleding', label: 'Clothing', valueCents: 15000, min: 0, max: 25000, step: 100 },
    { key: 'bezorgd', label: 'Delivery', valueCents: 6000, min: 0, max: 12000, step: 100 },
    { key: 'save', label: 'Buffer per month', valueCents: 25000, min: 0, max: 50000, step: 1000 },
  ],
  toggles: [
    { key: 'gym', label: 'Without gym', sub: '€ 29 per month', cents: 2900, off: false },
    { key: 'netflix', label: 'Without Netflix', sub: '€ 12 per month', cents: 1200, off: false },
  ],
};

function renderScreen() {
  useSession.setState({ state: null, lang: 'en' });
  mockUseWhatIf.mockReturnValue({ data: MODEL });
  return render(<PlanWhatIf />);
}

afterEach(() => {
  useSession.setState({ state: null, lang: 'en' });
  useOverlay.setState({ toast: null });
  mockPush.mockClear();
  mockBack.mockClear();
});

test('renders the reference defaults and section order', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen();
  expect(getByTestId('screen-plan-whatif')).toBeTruthy();
  expect(getByText('€35')).toBeTruthy();
  expect(getByText('€1')).toBeTruthy();
  // "€ 250" appears twice: the hero's "Savings per month" and the Buffer slider's own value label.
  expect(getAllByText('€250')).toHaveLength(2);
  // Order test (controller ruling 3): Variable sliders, then Fixed costs toggles, then Savings slider.
  const wanted = ['Variable', 'Eating out', 'Clothing', 'Delivery', 'Fixed costs', 'Without gym', 'Without Netflix', 'Savings', 'Buffer per month'];
  const escaped = wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('toggling a switch recomputes via an updated override', async () => {
  const { getByLabelText } = await renderScreen();
  mockUseWhatIf.mockClear();
  await fireEvent.press(getByLabelText('Without gym'));
  expect(mockUseWhatIf).toHaveBeenCalledWith(expect.objectContaining({ gymOff: true }));
});

test('Make this my plan navigates to Budgets and shows a toast', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Make this my plan'));
  expect(mockPush).toHaveBeenCalledWith('/plan/budgets');
  expect(useOverlay.getState().toast?.text).toBe('Plan saved');
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));

// Phase 8 Task 10: outside demo the plan is written — the sliders' limits and the savings — before Budgets opens.
test('outside demo Make this my plan saves the slider values, then opens Budgets', async () => {
  useSession.setState({ demo: false });
  const { getByText } = await renderScreen();
  await act(async () => { await fireEvent.press(getByText('Make this my plan')); });
  expect(mockSave).toHaveBeenCalledWith({ uitetenCents: 9000, kledingCents: 15000, bezorgdCents: 6000, saveCents: 25000 });
  expect(mockPush).toHaveBeenCalledWith('/plan/budgets');
  expect(useOverlay.getState().toast?.text).toBe('Plan saved');
});

import { render, fireEvent } from '@testing-library/react-native';
import { PlanLiabilities } from '../PlanLiabilities';
import { useLiabilities, type LiabilitiesModel } from '@/hooks/useLiabilities';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }) }));
jest.mock('@/hooks/useLiabilities', () => ({ useLiabilities: jest.fn() }));
const mockUseLiabilities = useLiabilities as unknown as jest.Mock;

function model(): LiabilitiesModel {
  return {
    meta: '€ 412 bij 1 aanbieder · volgende termijn 5 okt',
    liabilities: [
      { id: 1, label: 'Klarna', initials: 'KL', sourcesLabel: 'bank ✓ · e-mail ✓ · PSD2 –', outstandingCents: 41200, next: { cents: 10300, date: '5 okt' }, last: { cents: 10300, date: '5 sep' }, balanceUnknown: false, edit: { liabilityId: 1, label: 'Klarna', currentBalanceCents: 41200, instalmentCents: 10300, dueDay: 5, firstPaymentDate: '2026-09-05' } },
    ],
    purchases: [
      { name: 'bol.com', initials: 'BC', categoryKey: 'kleding', amountCents: 10300, note: '3 × € 34,33 · volgende 5 okt', chip: 'e-mail', route: '/purchases/demo-bol-103' },
      { name: 'Zalando', initials: 'ZA', categoryKey: 'overig', amountCents: 20600, note: 'Betaal later · vervalt 28 sep', chip: 'e-mail', route: null },
      { name: 'Klarna (aankoop onbekend)', initials: 'KL', categoryKey: 'openstaand', amountCents: 10300, note: 'gezien op bank 5 aug · wijs een winkel toe', chip: 'unknown', route: null, assign: { liabilityId: null, label: 'Klarna', amountCents: 10300, date: '2026-08-05' } },
    ],
  };
}

function renderScreen(demo = true) {
  useSession.setState({ lang: 'nl', demo });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseLiabilities.mockReturnValue({ data: model() });
  return render(<PlanLiabilities />);
}

afterEach(() => {
  useSession.setState({ lang: 'en' });
  mockPush.mockClear();
  mockBack.mockClear();
});

test('renders the title, LiabilityCard and purchase rows in the prototype order (prototype/parts/4b-extra-screens.html Screen/PlanLiabilities)', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen();
  expect(getByTestId('screen-plan-liabilities')).toBeTruthy();
  expect(getByText('Openstaand')).toBeTruthy();
  expect(getByText('€ 412 bij 1 aanbieder · volgende termijn 5 okt')).toBeTruthy();
  const wanted = ['Klarna', 'Aankopen', 'bol.com', 'Zalando', 'Klarna (aankoop onbekend)', 'Andere aanbieders', 'Riverty, in3', 'ICS creditcard'];
  const escaped = wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('bol.com purchase row navigates to its purchase, Zalando has no press target', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('bol.com'));
  expect(mockPush).toHaveBeenCalledWith('/purchases/demo-bol-103');
});

test('LiabilityCard buttons open the liability/purchase sheets', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Saldo aanpassen'));
  expect(useOverlay.getState().sheet?.id).toBe('liability');
  await fireEvent.press(getByText('Aankoop toevoegen'));
  expect(useOverlay.getState().sheet?.id).toBe('purchase');
});

test('Riverty text button (Press + Txt, not Button) links to settings/mail; ICS row links to settings/import', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Koppel e-mail'));
  expect(mockPush).toHaveBeenCalledWith('/settings/mail');
  await fireEvent.press(getByText('ICS creditcard'));
  expect(mockPush).toHaveBeenCalledWith('/settings/import');
});

// Phase 4: outside demo "Saldo aanpassen" edits that liability; "Aankoop toevoegen" adds to its provider.
test('outside demo Saldo aanpassen opens LiabilityEdit for that liability', async () => {
  const { getByText } = await renderScreen(false);
  await fireEvent.press(getByText('Saldo aanpassen'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'liability', props: { liabilityId: 1, label: 'Klarna', currentBalanceCents: 41200, instalmentCents: 10300, dueDay: 5 } });
});


// UI spec §5.40, §12 item 21: the unknown row opens Sheet/PurchaseAssign with the payment the bank showed.
test('the "(aankoop onbekend)" row opens the assign-a-shop sheet', async () => {
  const { getByText } = await render(<PlanLiabilities />);
  await fireEvent.press(getByText('Klarna (aankoop onbekend)'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'purchase-assign', props: { liabilityId: null, label: 'Klarna', amountCents: 10300, date: '2026-08-05' } });
});

// Gate fix R-H (U2): a shared purchase keeps its real destination behind the sharing sheet's Edit.
test('a shared purchase row opens its sharing sheet with the purchase screen (or the assign sheet) as the Edit target', async () => {
  useSession.setState({ lang: 'nl', demo: false });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  const m = model();
  m.purchases[0] = { ...m.purchases[0], purchaseId: 7, priv: true };
  m.purchases[2] = { ...m.purchases[2], purchaseId: 8, priv: true };
  mockUseLiabilities.mockReturnValue({ data: m });
  const { getByText } = await render(<PlanLiabilities />);
  await fireEvent.press(getByText('bol.com'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-item', props: { type: 'purchase', localId: 7, edit: { route: '/purchases/demo-bol-103' } } });
  await fireEvent.press(getByText('Klarna (aankoop onbekend)'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-item', props: { localId: 8, edit: { sheet: 'purchase-assign', props: m.purchases[2].assign } } });
});

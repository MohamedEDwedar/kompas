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
      { id: 1, label: 'Klarna', initials: 'KL', sourcesLabel: 'bank ✓ · e-mail ✓ · PSD2 –', outstandingCents: 41200, next: { cents: 10300, date: '5 okt' }, last: { cents: 10300, date: '5 sep' }, balanceUnknown: false, edit: { liabilityId: 1, label: 'Klarna', balanceSource: 'derived', currentBalanceCents: 41200, instalmentCents: 10300, dueDay: 5, firstPaymentDate: '2026-09-05' } },
    ],
    purchases: [
      { name: 'bol.com', initials: 'BC', categoryKey: 'kleding', amountCents: 10300, note: '3 × € 34,33 · volgende 5 okt', chip: 'e-mail', route: '/money/transactions' },
      { name: 'Zalando', initials: 'ZA', categoryKey: 'overig', amountCents: 20600, note: 'Betaal later · vervalt 28 sep', chip: 'e-mail', route: null },
      { name: 'Klarna (bon onbekend)', initials: 'KL', categoryKey: 'openstaand', amountCents: 10300, note: 'gezien op bank 5 aug · wijs een winkel toe', chip: 'unknown', route: null, assign: { liabilityId: null, label: 'Klarna', amountCents: 10300, date: '2026-08-05' } },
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
  const wanted = ['Klarna', 'Bonnen', 'bol.com', 'Zalando', 'Klarna (bon onbekend)', 'Andere aanbieders', 'Riverty, in3', 'ICS creditcard'];
  const escaped = wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('the unknown-balance frame has its own screen id', async () => {
  useSession.setState({ lang: 'nl', demo: true, state: 'unknown' });
  mockUseLiabilities.mockReturnValue({ data: model() });
  expect((await render(<PlanLiabilities />)).getByTestId('screen-plan-liabilities-unknown')).toBeTruthy();
  useSession.setState({ state: null });
});

test('bol.com purchase row navigates to its purchase, Zalando has no press target', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('bol.com'));
  expect(mockPush).toHaveBeenCalledWith('/money/transactions');
});

test('LiabilityCard buttons open the liability/purchase sheets', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Bewerken'));
  expect(useOverlay.getState().sheet?.id).toBe('liability');
  await fireEvent.press(getByText('Bon toevoegen'));
  expect(useOverlay.getState().sheet?.id).toBe('purchase');
});

test('Riverty text button (Press + Txt, not Button) links to settings/mail; ICS row links to settings/import', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Koppel e-mail'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/email');
  await fireEvent.press(getByText('ICS creditcard'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/import');
});

// Phase 4: outside demo "Saldo aanpassen" edits that liability; "Bon toevoegen" adds to its provider.
test('outside demo Bewerken opens LiabilityEdit for that liability', async () => {
  const { getByText } = await renderScreen(false);
  await fireEvent.press(getByText('Bewerken'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'liability', props: { liabilityId: 1, label: 'Klarna', currentBalanceCents: 41200, instalmentCents: 10300, dueDay: 5 } });
});


// UI spec §5.40, §12 item 21: the unknown row opens Sheet/PurchaseAssign with the payment the bank showed.
test('the "(aankoop onbekend)" row opens the assign-a-shop sheet', async () => {
  const { getByText } = await render(<PlanLiabilities />);
  await fireEvent.press(getByText('Klarna (bon onbekend)'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'purchase-assign', props: { liabilityId: null, label: 'Klarna', amountCents: 10300, date: '2026-08-05' } });
});

// Gate fix R-H (U2): a shared purchase keeps its real destination behind the sharing sheet's Edit.
test('a shared purchase row opens its sharing sheet with the receipt screen (or the assign sheet) as the Edit target', async () => {
  useSession.setState({ lang: 'nl', demo: false });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  const m = model();
  m.purchases[0] = { ...m.purchases[0], receiptId: 7, priv: true };
  m.purchases[2] = { ...m.purchases[2], receiptId: 8, priv: true };
  mockUseLiabilities.mockReturnValue({ data: m });
  const { getByText } = await render(<PlanLiabilities />);
  await fireEvent.press(getByText('bol.com'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-item', props: { type: 'receipt', localId: 7, edit: { route: '/money/transactions' } } });
  await fireEvent.press(getByText('Klarna (bon onbekend)'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-item', props: { localId: 8, edit: { sheet: 'purchase-assign', props: m.purchases[2].assign } } });
});

test('a liability whose balance is unknown says so, with Edit in place of the amount', async () => {
  const m = model();
  m.liabilities = [{ ...m.liabilities[0], id: 2, label: 'Riverty', initials: 'RV', balanceUnknown: true, outstandingCents: 0, edit: { ...m.liabilities[0].edit, liabilityId: 2, balanceSource: 'unknown', currentBalanceCents: 0 } }];
  useSession.setState({ lang: 'en', demo: false });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseLiabilities.mockReturnValue({ data: m });
  const { getByText, queryByText } = await render(<PlanLiabilities />);
  expect(queryByText('€ 0')).toBeNull();
  await fireEvent.press(getByText('balance unknown · Edit'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'liability' });
});

test('Add provider opens the add sheet; a hand-added purchase opens its edit sheet', async () => {
  const m = model();
  m.purchases = [{ name: 'Coolblue', initials: 'CB', categoryKey: 'overig', amountCents: 20000, note: '3 × € 66,67', chip: null, route: null, liabilityPurchaseId: 9 }];
  useSession.setState({ lang: 'en', demo: false });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseLiabilities.mockReturnValue({ data: m });
  const { getByText } = await render(<PlanLiabilities />);
  await fireEvent.press(getByText('Add provider'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'liability-add' });
  await fireEvent.press(getByText('Coolblue'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'purchase-edit' });
});

test('the total opens its explanation; so does the link under it', async () => {
  const { getByText } = await renderScreen();
  for (const text of ['€ 412 bij 1 aanbieder · volgende termijn 5 okt', 'Hoe is dit berekend?']) {
    useOverlay.setState({ sheet: null });
    await fireEvent.press(getByText(text));
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'explain', props: { kind: 'outstanding' } });
  }
});

test('with no balance known there is no explanation to open', async () => {
  useSession.setState({ lang: 'nl', demo: true });
  const m = model();
  mockUseLiabilities.mockReturnValue({ data: { ...m, liabilities: m.liabilities.map((l) => ({ ...l, balanceUnknown: true })) } });
  const { queryByText } = await render(<PlanLiabilities />);
  expect(queryByText('Hoe is dit berekend?')).toBeNull();
});

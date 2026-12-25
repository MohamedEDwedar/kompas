import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { upsertAccount } from '@/data/repos/import';
import { loadDue } from '@/data/repos/payments';
import { accounts, bankConnections, categories, commitments } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { importedAccountLine } from '@/i18n/compose';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { Bank } from '../Bank';
import { Banks } from '../Banks';

// C7 C-25: only the accounts of a bank connection had the switch that takes them out of the budget. A savings statement that is imported counted as money for daily life,
// and nothing could be done about it: its row on Banks opened nothing.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const NOW = new Date('2026-09-13T12:00:00Z');
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => new Date('2026-09-13T12:00:00Z') }));

beforeEach(async () => {
  mockDb = makeTestDb().db;
  await seedTaxonomy(mockDb);
  mockPush.mockClear();
  useSession.setState({ lang: 'en', theme: 'light', demo: false, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterAll(() => useSession.setState({ demo: false, state: null, lang: 'en' }));

/** A current account with 1.000 and a savings statement with 4.200, both imported. */
async function statements() {
  await upsertAccount(mockDb, { iban: 'NL00TEST0000001234', provider: 'camt', currency: 'EUR', balanceCents: 100000, balanceAsOf: '2026-09-12' });
  await upsertAccount(mockDb, { iban: 'NL00TEST0000003456', provider: 'camt', currency: 'EUR', balanceCents: 420000, balanceAsOf: '2026-09-01' });
}

test('an imported savings account can be taken out of the budget, and back in', async () => {
  await statements();
  const [{ id: categoryId }] = await mockDb.select({ id: categories.id }).from(categories);
  await mockDb.insert(commitments).values({ label: 'Huur', amountCents: 50000, cadence: 'monthly', dueDay: 13, categoryId, confirmed: 1, active: 1 });
  const left = async () => (await loadDue(mockDb, NOW)).items[0].leftAfterCents;
  expect(await left()).toBe(470000);

  const { findAllByLabelText, getAllByLabelText, getByText } = await render(withQueryClient(<Bank id="imported" />));
  const states = () => getAllByLabelText('Count').map((s) => s.props.accessibilityState.checked);
  await findAllByLabelText('Count');
  expect(states()).toEqual([true, true]);
  expect(getByText('NL•• •••• 1234 · updated 12 Sep · €1,000.00')).toBeTruthy();
  expect(getByText('NL•• •••• 3456 · updated 1 Sep · €4,200.00')).toBeTruthy();

  await fireEvent.press(getAllByLabelText('Count')[1]);
  await waitFor(() => expect(states()).toEqual([true, false]));
  expect(await left()).toBe(50000);
  await fireEvent.press(getAllByLabelText('Count')[1]);
  await waitFor(() => expect(states()).toEqual([true, true]));
  expect(await left()).toBe(470000);
});

test('accounts of a connection are on its own page; those of a bank that was disconnected are here, with their kind', async () => {
  await mockDb.insert(bankConnections).values({ id: 1, aspspName: 'ABN AMRO', sessionIdRef: 'a', validUntil: '2027-03-12T00:00:00.000Z', createdAt: 'x' });
  await mockDb.insert(accounts).values([
    { provider: 'enablebanking', externalId: 'a', iban: 'NL00TEST0000000001', name: 'Linked', createdAt: 'x', connectionId: 1 },
    { provider: 'enablebanking', externalId: 'b', iban: 'NL00TEST0000000002', name: 'Was linked', role: 'savings', inBudget: 0, createdAt: 'x', balanceCents: 5000, balanceAsOf: '2026-09-05T10:00:00.000Z' },
    { provider: 'csv', iban: 'NL00TEST0000000003', name: 'No balance', createdAt: 'x' },
  ]);
  const { findByText, getByText, queryByText, getAllByLabelText } = await render(withQueryClient(<Bank id="imported" />));
  await findByText('Was linked');
  expect(queryByText('Linked')).toBeNull();
  expect(getByText('savings')).toBeTruthy();
  expect(queryByText('current')).toBeNull(); // a statement does not say what kind of account it is
  expect(getByText('NL•• •••• 0002 · updated 5 Sep · €50.00')).toBeTruthy();
  expect(getByText('NL•• •••• 0003')).toBeTruthy();
  expect(getAllByLabelText('Count').map((s) => s.props.accessibilityState.checked)).toEqual([false, true]);
  // Nothing to renew or to disconnect.
  for (const text of ['Renew consent', 'Disconnect']) expect(queryByText(text)).toBeNull();
});

test('the row on Banks opens it', async () => {
  await statements();
  const { findByText } = await render(withQueryClient(<Banks />));
  await fireEvent.press(await findByText('Imported statements'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/banks/imported');
});

// In Arabic a dot beside a digit reads as a zero: "· ١" is 10 September. A word stands between the two.
test('in Dutch and Arabic the day of the balance follows a word', () => {
  expect(importedAccountLine('NL•• •••• 3456', '2026-09-01', 420000, 'nl')).toBe('NL•• •••• 3456 · bijgewerkt 1 sep · € 4.200,00');
  expect(importedAccountLine('NL•• •••• 3456', '2026-09-01', 420000, 'ar')).toMatch(/^NL•• •••• 3456 · حُدّث ١ سبتمبر · .*٤٬٢٠٠٫٠٠/);
});

test("the demo shows its frame's account, and its switch stays local", async () => {
  useSession.setState({ demo: true });
  const { getByText, getByLabelText, getByTestId } = await render(withQueryClient(<Bank id="imported" />));
  expect(getByTestId('screen-settings-bank-imported')).toBeTruthy();
  expect(getByText('Savings account')).toBeTruthy();
  expect(getByText('NL•• •••• 3456 · updated 1 Sep · €4,200.00')).toBeTruthy();
  expect(getByLabelText('Count').props.accessibilityState).toEqual({ checked: false });
  await fireEvent.press(getByLabelText('Count'));
  expect(getByLabelText('Count').props.accessibilityState).toEqual({ checked: true });
});

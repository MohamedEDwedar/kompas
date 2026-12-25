import { act, fireEvent, render } from '@testing-library/react-native';
import fs from 'node:fs';
import path from 'node:path';
import { StyleSheet } from 'react-native';
import { PlusFab } from '../PlusFab';
import { Plus, PlusPlan } from '../sheets/Plus';
import { useOverlay, sheetIdFromPrototype } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';

let mockPath = '/';
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useRouter: () => ({ push: mockPush }) }));

beforeEach(() => { mockPath = '/'; mockPush.mockClear(); useOverlay.setState({ sheet: null }); useSession.setState({ lang: 'en', demo: true }); });

test.each(['/', '/money', '/plan', '/agenda'])('the + button shows on %s', async (p) => {
  mockPath = p;
  const r = await render(withSafeArea(<PlusFab />));
  expect(r.getByTestId('plus-fab')).toBeTruthy();
});

test.each(['/shopping', '/money/transactions', '/money/receipts/2', '/plan/fixed', '/settings', '/inbox', '/assistant', '/scan', '/shopping/lists/x'])('and not on %s', async (p) => {
  mockPath = p;
  const r = await render(withSafeArea(<PlusFab />));
  expect(r.queryByTestId('plus-fab')).toBeNull();
});

test('it carries the Add label and sits at the logical end, so it is on the left in Arabic', async () => {
  const r = await render(withSafeArea(<PlusFab />));
  const fab = r.getByLabelText('Add');
  const style = StyleSheet.flatten(fab.props.style);
  expect(style.end).toBe(16);
  expect(style.right).toBeUndefined();
  expect(style.left).toBeUndefined();
});

test('pressing it opens the plus sheet', async () => {
  const r = await render(withSafeArea(<PlusFab />));
  await act(async () => { fireEvent.press(r.getByTestId('plus-fab')); });
  expect(useOverlay.getState().sheet?.id).toBe('plus');
});

test('the prototype ids sh-plus and sh-plus-plan map to sheets', () => {
  expect(sheetIdFromPrototype('sh-plus')).toBe('plus');
  expect(sheetIdFromPrototype('sh-plus-plan')).toBe('plus-plan');
});

test('the plus sheet has the six entries, each doing what the prototype says', async () => {
  const r = await render(withSafeArea(<Plus />));
  for (const label of ['Scan a receipt', 'Cash payment', 'Appointment', 'Reminder or to-do', 'Fixed cost or income', 'Can I afford it?']) expect(r.getByText(label)).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Cash payment')); });
  expect(useOverlay.getState().sheet?.id).toBe('cash');
  await act(async () => { fireEvent.press(r.getByText('Appointment')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'agenda-item', props: { kind: 'appointment' } });
  await act(async () => { fireEvent.press(r.getByText('Reminder or to-do')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'agenda-item', props: { kind: 'reminder' } });
  await act(async () => { fireEvent.press(r.getByText('Fixed cost or income')); });
  expect(useOverlay.getState().sheet?.id).toBe('plus-plan');
  await act(async () => { fireEvent.press(r.getByText('Can I afford it?')); });
  expect(useOverlay.getState().sheet?.id).toBe('afford');
  await act(async () => { fireEvent.press(r.getByText('Scan a receipt')); });
  expect(mockPush).toHaveBeenCalledWith('/scan');
});

test('plus-plan opens the fixed-cost and the income sheets over the current screen', async () => {
  const r = await render(withSafeArea(<PlusPlan />));
  await act(async () => { fireEvent.press(r.getByText('Fixed cost')); });
  expect(useOverlay.getState().sheet?.id).toBe('candidate');
  await act(async () => { fireEvent.press(r.getByText('Income')); });
  expect(useOverlay.getState().sheet?.id).toBe('income');
  expect(mockPush).not.toHaveBeenCalled();
});

test('the menu has no collapsing and the brand bar is gone', () => {
  const src = path.resolve(__dirname, '../..');
  for (const f of ['state/drawerGroups.ts', 'hooks/useDrawerGroups.ts', 'components/BrandBar.tsx']) {
    expect(fs.existsSync(path.join(src, f))).toBe(false);
  }
});

test('the Add label follows a language switch made after mount', async () => {
  const r = await render(withSafeArea(<PlusFab />));
  await act(async () => { useSession.setState({ lang: 'ar' }); });
  expect(r.getByTestId('plus-fab').props.accessibilityLabel).not.toBe('Add');
});

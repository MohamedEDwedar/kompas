import { render, fireEvent } from '@testing-library/react-native';
import { InboxSenders } from '../InboxSenders';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { SENDERS as mockSenders } from '@/data/demo/senders';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, push: jest.fn() }) }));
jest.mock('@/hooks/useProposedSenders', () => ({ useProposedSenders: () => ({ data: mockSenders }) }));
jest.mock('@/hooks/usePlanWrites', () => ({ useConfirmSender: () => ({ mutateAsync: jest.fn() }), useBlockSender: () => ({ mutateAsync: jest.fn() }) }));

beforeEach(() => { useSession.setState({ lang: 'en', demo: true }); useOverlay.setState({ toast: null }); });
afterEach(() => useSession.setState({ demo: false }));

test('the proposed mail senders stay: Add and Block per sender, no fixed-cost or income queue chips', async () => {
  const { getByTestId, getByText, getAllByText, queryByText } = await render(<InboxSenders />);
  expect(getByTestId('screen-settings-mail-senders')).toBeTruthy();
  expect(getByText('2 senders found')).toBeTruthy();
  expect(getAllByText('Add')).toHaveLength(2);
  expect(queryByText(/Fixed costs|Income|to confirm/)).toBeNull();
  await fireEvent.press(getAllByText('Block')[0]);
  expect(useOverlay.getState().toast?.text).toBe('Sender blocked');
});

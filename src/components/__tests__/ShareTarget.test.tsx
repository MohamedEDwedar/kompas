import { render } from '@testing-library/react-native';
import { ShareTarget } from '../ShareTarget';
import { useOverlay } from '@/state/overlay';

// Phase 6b Task 3: a share opens the check with the amount and the shared title, once.
const mockClear = jest.fn();
let mockText: string | null = null;
jest.mock('@/platform/share', () => ({ useIncomingText: () => ({ text: mockText, clear: mockClear }) }));

beforeEach(() => { useOverlay.setState({ sheet: null }); mockClear.mockClear(); });

test('shared text opens Check prefilled and clears the share', async () => {
  mockText = 'Nike Air Max 90 € 129,95 https://www.zalando.nl/x';
  await render(<ShareTarget />);
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'check', props: { amountText: '129,95', label: 'Nike Air Max 90' } }));
  expect(mockClear).toHaveBeenCalled();
});

test('nothing shared: nothing opens', async () => {
  mockText = null;
  await render(<ShareTarget />);
  expect(useOverlay.getState().sheet).toBeNull();
  expect(mockClear).not.toHaveBeenCalled();
});

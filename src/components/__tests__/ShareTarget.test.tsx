import { render } from '@testing-library/react-native';
import { ShareTarget } from '../ShareTarget';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

// Phase 6b Task 3: a share opens "Can I afford it?" with the amount and the shared title, once.
const mockClear = jest.fn();
let mockText: string | null = null;
jest.mock('@/platform/registry', () => ({ ...jest.requireActual('@/platform/registry'), incomingShare: () => ({ useText: () => ({ text: mockText, clear: mockClear }) }) }));

beforeEach(() => { useOverlay.setState({ sheet: null }); mockClear.mockClear(); });

// English first (Task 5 follow-up): the amount is pre-filled in the owner's notation.
test.each([['en', '129.95'], ['nl', '129,95'], ['ar', '١٢٩٫٩٥']] as const)('shared text opens "Can I afford it?" prefilled and clears the share (%s)', async (lang, amountText) => {
  useSession.setState({ lang, digits: 'auto' });
  mockText = 'Nike Air Max 90 € 129,95 https://www.zalando.nl/x';
  await render(<ShareTarget />);
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'afford', props: { amountText, label: 'Nike Air Max 90' } }));
  expect(mockClear).toHaveBeenCalled();
  useSession.setState({ lang: 'en' });
});

test('nothing shared: nothing opens', async () => {
  mockText = null;
  await render(<ShareTarget />);
  expect(useOverlay.getState().sheet).toBeNull();
  expect(mockClear).not.toHaveBeenCalled();
});

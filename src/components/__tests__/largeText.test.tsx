import { PixelRatio, StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { useSession } from '@/state/session';
import { Banner } from '../Banner';
import { Chip } from '../Chip';
import { PlanCard, PlanSummary, PlanTeaser } from '../PlanCards';

// Seen on the emulator at 200 % text, in three languages (run 51848728353): a banner's words in a column three letters wide beside its button, a plan's
// amount past the edge of its card, and "Cheapest found" cut off. React Native's own mock says 200 %, so the usual size is asked for too.
const at = async <T,>(scale: number, run: () => Promise<T>): Promise<T> => { const spy = jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(scale); try { return await run(); } finally { spy.mockRestore(); } };
beforeEach(() => useSession.setState({ lang: 'en' }));

test('a banner puts its actions under the words at large text', async () => {
  const direction = async (actions: { label: string; onPress: () => void }[]) => { const r = await render(withSafeArea(<Banner title="Without an AI key, Kompas counts few prices." actions={actions} />)); const s = StyleSheet.flatten(r.getByTestId('banner').props.style).flexDirection; await r.unmount(); return s; };
  const key = [{ label: 'Add a key', onPress: () => undefined }];
  expect([await at(1, () => direction(key)), await at(1.3, () => direction(key)), await at(2, () => direction(key)), await at(2, () => direction([]))]).toEqual(['row', 'row', 'column', 'row']);
});

test('a small chip shows all its words at large text', async () => {
  const lines = async () => { const r = await render(withSafeArea(<Chip sm brand label="cheaper than your usual shop" />)); const n = r.getByText('cheaper than your usual shop').props.numberOfLines; await r.unmount(); return n; };
  expect([await at(1, lines), await at(2, lines)]).toEqual([1, undefined]);
});

test('the amount of a plan goes to the next line when it does not fit beside the name', async () => {
  const r = await render(withSafeArea(<>
    <PlanTeaser title="Suggested plan" cents={3493} stores="Lidl" onPress={() => undefined} />
    <PlanSummary title="Two shops" change="Change plan" cents={3493} meta="2 shops" onChange={() => undefined} />
    <PlanCard id="two" title="Cheapest per item" cents={3493} stores={['Lidl']} priced="11 of 12 items priced" selected onPress={() => undefined} />
  </>));
  expect(r.getAllByTestId('plan-head').map((n) => StyleSheet.flatten(n.props.style).flexWrap)).toEqual(['wrap', 'wrap', 'wrap']);
});

import { render } from '@testing-library/react-native';
import { AspspPicker } from '../AspspPicker';
import { aspspList } from '@/hooks/settings/aspsps';
import { useSession } from '@/state/session';

beforeEach(() => { useSession.setState({ lang: 'en', theme: 'light', demo: false, state: null }); });

// The pixel gate can't see same-shape rows in the wrong order (controller ruling 3) — pins
// prototype/parts/4c-extra-screens.html:147-153's ASPSP order and ABN AMRO's own "already connected" chip.
test('lists the seven demo ASPSPs in the prototype order with the chip only on ABN AMRO', async () => {
  const banks = aspspList();
  const { getAllByText, queryAllByText } = await render(<AspspPicker banks={banks} onPick={jest.fn()} />);

  const names = getAllByText(/^(ABN AMRO|ING|Rabobank|bunq|Revolut|Triodos|ASN Bank)$/).map((el) => el.props.children);
  expect(names).toEqual(['ABN AMRO', 'ING', 'Rabobank', 'bunq', 'Revolut', 'Triodos', 'ASN Bank']);

  expect(queryAllByText('already connected')).toHaveLength(1);
});

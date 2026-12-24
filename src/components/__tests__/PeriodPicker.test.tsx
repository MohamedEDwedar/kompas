import { StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { PeriodPicker } from '../PeriodPicker';
import { useSession } from '@/state/session';

afterEach(() => useSession.setState({ lang: 'en' }));

const props = { label: '24 Aug – 23 Sep', note: 'Compared with the same days last period', canPrev: true, canNext: false, onPrev: jest.fn(), onNext: jest.fn(), onOpen: jest.fn() };
beforeEach(() => jest.clearAllMocks());

test('an arrow steps the period; one that leads nowhere is off and at 35 %', async () => {
  const r = await render(<PeriodPicker {...props} />);
  await act(async () => fireEvent.press(r.getByLabelText('Previous period')));
  await act(async () => fireEvent.press(r.getByLabelText('Next period')));
  expect(props.onPrev).toHaveBeenCalledTimes(1);
  expect(props.onNext).not.toHaveBeenCalled();
  const next = r.getByLabelText('Next period');
  expect(next.props.accessibilityState).toMatchObject({ disabled: true });
  expect(StyleSheet.flatten(next.props.style).opacity).toBe(0.35);
});

test('the label opens the sheet and is named "Choose a period" with the range; the note shows only when there is one', async () => {
  const r = await render(<PeriodPicker {...props} />);
  await act(async () => fireEvent.press(r.getByLabelText('Choose a period 24 Aug – 23 Sep')));
  expect(props.onOpen).toHaveBeenCalledTimes(1);
  expect(r.getByText('Compared with the same days last period')).toBeTruthy();
  await r.rerender(<PeriodPicker {...props} note={null} />);
  expect(r.queryByText('Compared with the same days last period')).toBeNull();
});

test('in Arabic the arrows are mirrored: the earlier one, at the right, points right', async () => {
  useSession.setState({ lang: 'ar' });
  const r = await render(<PeriodPicker {...props} />);
  const icons = r.getAllByTestId(/^icon-chev-[lr]$/).map((i) => i.props.testID);
  expect(icons).toEqual(['icon-chev-r', 'icon-chev-l']);
});

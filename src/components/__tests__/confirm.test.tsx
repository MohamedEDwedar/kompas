import { render, fireEvent, act } from '@testing-library/react-native';
import { ConfirmCard, type CandidateModel } from '../ConfirmCard';
import { useSession } from '@/state/session';

// task-3-brief.md Step 1: pin the session to Dutch (the id space t()/tr() are keyed by), same
// convention as rows.test.tsx/overlay-ui.test.tsx.
const prevLang = useSession.getState().lang;
beforeAll(() => useSession.setState({ lang: 'nl' }));
afterAll(() => useSession.setState({ lang: prevLang }));

const c: CandidateModel = {
  id: 1,
  name: 'Disney+',
  initials: 'D',
  categoryKey: 'abonnementen',
  categoryLabel: 'Abonnementen',
  amountCents: 899,
  cadence: 'monthly',
  cadenceLabel: 'maandelijks',
  seenLabel: 'gezien 3×, laatste 11 sep',
  sure: true,
  day: 11,
  seen: [],
};

test('confirm card shows the sure chip and calls onConfirm', async () => {
  const onConfirm = jest.fn();
  const { getByText } = await render(<ConfirmCard c={c} onConfirm={onConfirm} onDismiss={() => {}} onEdit={() => {}} />);
  expect(getByText('hoge zekerheid')).toBeTruthy();
  fireEvent.press(getByText('Bevestigen'));
  expect(onConfirm).toHaveBeenCalled();
});

test('confirm card hides the sure chip when not sure', async () => {
  const { queryByText } = await render(
    <ConfirmCard c={{ ...c, sure: false }} onConfirm={() => {}} onDismiss={() => {}} onEdit={() => {}} />,
  );
  expect(queryByText('hoge zekerheid')).toBeNull();
});

test('confirm card calls onEdit when the name/avatar row is pressed', async () => {
  const onEdit = jest.fn();
  const { getByText } = await render(<ConfirmCard c={c} onConfirm={() => {}} onDismiss={() => {}} onEdit={onEdit} />);
  fireEvent.press(getByText('Disney+'));
  expect(onEdit).toHaveBeenCalled();
});

test('confirm card calls onDismiss when Negeren is pressed', async () => {
  const onDismiss = jest.fn();
  const { getByText } = await render(<ConfirmCard c={c} onConfirm={() => {}} onDismiss={onDismiss} onEdit={() => {}} />);
  fireEvent.press(getByText('Negeren'));
  expect(onDismiss).toHaveBeenCalled();
});

test('confirm card shows the category chip, amount and composed meta', async () => {
  const { getByText } = await render(<ConfirmCard c={c} onConfirm={() => {}} onDismiss={() => {}} onEdit={() => {}} />);
  expect(getByText('€ 8,99')).toBeTruthy();
  expect(getByText('Abonnementen')).toBeTruthy();
  // prototype/parts/7-js.html candidateCard(): `${c.c} · ${c.seen}` — cadence, not category (the
  // category is the chip below, asserted above) — task-6 fix: was rendering categoryLabel here too.
  expect(getByText('maandelijks · gezien 3×, laatste 11 sep')).toBeTruthy();
});

// prototype/parts/1-head.html:252-260 `.confirm{transition:opacity var(--dur-row),max-height
// var(--dur-row)}` (--dur-row:180ms, :42) + `.confirm.gone{opacity:0;max-height:0}` — `gone` flipping
// true animates over 180ms rather than snapping straight to the end state.
function flatStyle(props: Record<string, unknown>) {
  const style = props.style;
  return Array.isArray(style) ? Object.assign({}, ...style) : style;
}

test('confirm card collapses opacity/max-height over 180ms when gone flips true', async () => {
  jest.useFakeTimers();
  const { getByTestId, rerender } = await render(<ConfirmCard c={c} onConfirm={() => {}} onDismiss={() => {}} onEdit={() => {}} />);
  expect(flatStyle(getByTestId('confirm-card').props)).toEqual(expect.objectContaining({ opacity: 1, maxHeight: 260 }));
  await act(async () => { rerender(<ConfirmCard c={c} onConfirm={() => {}} onDismiss={() => {}} onEdit={() => {}} gone />); });
  // Still mid-flight right after the prop flips (the timing animation hasn't ticked yet).
  expect(flatStyle(getByTestId('confirm-card').props)).toEqual(expect.objectContaining({ opacity: 1, maxHeight: 260 }));
  await act(async () => { jest.advanceTimersByTime(180); });
  expect(flatStyle(getByTestId('confirm-card').props)).toEqual(expect.objectContaining({ opacity: 0, maxHeight: 0 }));
  jest.useRealTimers();
});

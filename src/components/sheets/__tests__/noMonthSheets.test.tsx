import type { ReactNode } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { CandidateEdit } from '../CandidateEdit';
import { IncomeEdit } from '../IncomeEdit';
import { sheetIdFromPrototype, sheetPropsFromPrototype, useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { t, trStored } from '@/i18n';

// Clarity C6: the month and the amount set aside in the sheets of a fixed cost and an income. What the owner did not fill in is stored as not known.
const mockSave = jest.fn(async (_v: unknown) => 7);
const mockSaveIncome = jest.fn(async (_v: unknown) => 4);
jest.mock('@/hooks/usePlanWrites', () => ({
  useSaveCommitment: () => ({ mutateAsync: mockSave }), useDeleteCommitment: () => ({ mutateAsync: jest.fn() }),
  useSaveIncome: () => ({ mutateAsync: mockSaveIncome }), useDeleteIncome: () => ({ mutateAsync: jest.fn() }),
}));
jest.mock('@/hooks/useToday', () => ({ useToday: () => ({ data: { payday: 24, explain: { incomeCents: 330000 } } }) }));

const renderSheet = (node: ReactNode) => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));
const pressedMonths = (r: Awaited<ReturnType<typeof renderSheet>>) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].filter((m) => r.queryByRole('button', { name: m, selected: true }));
const save = (r: Awaited<ReturnType<typeof renderSheet>>) => act(async () => { fireEvent.press(r.getByText('Save')); });
const RESERVE = 'Set aside per month';

const holiday = { id: 15, name: 'Vakantie', amountCents: 120000, cadence: 'yearly' as const, day: 1, month: 7, categoryLabel: 'Overig', categoryKey: 'overig', seen: [] };

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'candidate' }, dialog: null, toast: null });
  jest.clearAllMocks();
});
afterEach(() => { jest.useRealTimers(); useSession.setState({ lang: 'en', demo: false, state: null }); });

describe('a fixed cost: what is set aside', () => {
  test('only for a quarterly or yearly cost; empty, with its share of the amount as the hint, and stored as not set', async () => {
    const r = await renderSheet(<CandidateEdit {...holiday} reserveCents={null} />);
    const field = r.getByLabelText(RESERVE);
    expect([field.props.value, field.props.placeholder]).toEqual(['', '100.00']);
    expect(r.getByText('Calculated automatically; adjust if you like')).toBeTruthy();
    await fireEvent.changeText(r.getByLabelText('Amount'), '600');
    expect(r.getByLabelText(RESERVE).props.placeholder).toBe('50.00');
    await fireEvent.press(r.getByText('Quarterly'));
    expect(r.getByLabelText(RESERVE).props.placeholder).toBe('200.00');
    await save(r);
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 15, cadence: 'quarterly', reserveCents: null }));
  });

  test.each([['25', 2500], ['0', 0], ['0,00', 0], ['', null]])('typing "%s" stores %p', async (typed, stored) => {
    const r = await renderSheet(<CandidateEdit {...holiday} reserveCents={9000} />);
    expect(r.getByLabelText(RESERVE).props.value).toBe('90.00');
    await fireEvent.changeText(r.getByLabelText(RESERVE), typed);
    await save(r);
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 15, reserveCents: stored }));
  });

  test('a 0 the owner typed before is shown and stays 0', async () => {
    const r = await renderSheet(<CandidateEdit {...holiday} reserveCents={0} />);
    expect(r.getByLabelText(RESERVE).props.value).toBe('0.00');
    await save(r);
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ reserveCents: 0 }));
  });

  test.each(['abc', '-5'])('"%s" is no amount: it is refused, not read as empty', async (typed) => {
    const r = await renderSheet(<CandidateEdit {...holiday} reserveCents={null} />);
    await fireEvent.changeText(r.getByLabelText(RESERVE), typed);
    await save(r);
    expect(r.getByText('Enter an amount.')).toBeTruthy();
    expect(mockSave).not.toHaveBeenCalled();
  });

  test('a monthly cost has no such field; one that becomes monthly keeps none', async () => {
    const r = await renderSheet(<CandidateEdit {...holiday} reserveCents={9000} />);
    await fireEvent.press(r.getByText('Monthly'));
    expect(r.queryByLabelText(RESERVE)).toBeNull();
    await save(r);
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ cadence: 'monthly', dueMonth: null, reserveCents: null }));
  });

  test('the category picker brings back what was typed, a 0 and a missing month too', async () => {
    const r = await renderSheet(<CandidateEdit {...holiday} month={null} reserveCents={9000} />);
    await fireEvent.changeText(r.getByLabelText(RESERVE), '0');
    await fireEvent.press(r.getByText('Change'));
    (useOverlay.getState().sheet!.props as { onDismiss: () => void }).onDismiss();
    const again = await renderSheet(<CandidateEdit {...(useOverlay.getState().sheet!.props as object)} />);
    expect(pressedMonths(again)).toEqual([]);
    await save(again);
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 15, dueMonth: null, reserveCents: 0 }));
  });
});

describe('a month nobody knows', () => {
  test('a fixed cost without one opens with none chosen, and Save stores none; a chosen one is stored', async () => {
    const r = await renderSheet(<CandidateEdit {...holiday} month={null} reserveCents={null} />);
    expect(pressedMonths(r)).toEqual([]);
    await save(r);
    expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 15, dueMonth: null }));
    await fireEvent.press(r.getByText('Oct'));
    expect(pressedMonths(r)).toEqual(['Oct']);
    await save(r);
    expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 15, dueMonth: 10 }));
  });

  test('a monthly cost that becomes yearly gets no month by itself either', async () => {
    const r = await renderSheet(<CandidateEdit {...holiday} cadence="monthly" month={null} />);
    await fireEvent.press(r.getByText('Yearly'));
    await save(r);
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ cadence: 'yearly', dueMonth: null }));
  });

  const edit = { id: 4, label: 'Vakantiegeld', amountCents: 196000, cadence: 'yearly' as const, dayOfMonth: null, month: null, isPrimary: false };
  test('an income without one opens on Yearly with none chosen and an empty day, and Save stores none', async () => {
    const r = await renderSheet(<IncomeEdit edit={edit} />);
    expect(pressedMonths(r)).toEqual([]);
    expect(r.getByLabelText('Day').props.value).toBe('');
    await save(r);
    expect(mockSaveIncome).toHaveBeenLastCalledWith(expect.objectContaining({ id: 4, cadence: 'yearly', month: null, dayOfMonth: null }));
    await fireEvent.press(r.getByText('May'));
    await save(r);
    expect(mockSaveIncome).toHaveBeenLastCalledWith(expect.objectContaining({ id: 4, month: 5 }));
  });

  test('a monthly income that becomes yearly gets no month by itself either; a new one starts on May, as the frame', async () => {
    const r = await renderSheet(<IncomeEdit edit={{ ...edit, cadence: 'monthly', dayOfMonth: 24 }} />);
    await fireEvent.press(r.getByText('Yearly'));
    expect(pressedMonths(r)).toEqual([]);
    const fresh = await renderSheet(<IncomeEdit />);
    await fireEvent.press(fresh.getByText('Yearly'));
    expect(pressedMonths(fresh)).toEqual(['May']);
  });

  test('the frame sh-income-nomonth: Holiday allowance, Yearly, no month, no day, not the regular income, no "Found" line', async () => {
    expect(sheetIdFromPrototype('sh-income-nomonth')).toBe('income');
    useSession.setState({ demo: true });
    const r = await renderSheet(<IncomeEdit {...(sheetPropsFromPrototype('sh-income-nomonth') as object)} />);
    expect(r.getByLabelText('Name').props.value).toBe('Holiday allowance');
    expect(r.getByLabelText('Amount').props.value).toBe('1960.00');
    expect(r.getByLabelText('Day').props.value).toBe('');
    expect(pressedMonths(r)).toEqual([]);
    expect(r.getByRole('switch').props.accessibilityState).toMatchObject({ checked: false });
    expect(r.queryByText(/^Found/)).toBeNull();
    expect(r.getByText('Delete')).toBeTruthy();
  });
});

// Review of Task 12, I-1: the field shows a stored name in the language of the screen. Saved as it stands there, a correction of the amount renamed the
// cost for good, for a partner it is shared with too, and a debit under the stored name no longer found it.
describe('the stored name stays unless the owner changes it', () => {
  type R = Awaited<ReturnType<typeof renderSheet>>;
  const saveIn = (r: R, lang: 'en' | 'ar') => act(async () => { fireEvent.press(r.getByText(t('save', lang))); });
  const reopened = () => renderSheet(<CandidateEdit {...(useOverlay.getState().sheet!.props as object)} />);
  const picker = () => useOverlay.getState().sheet!.props as { onDismiss: () => void; onSelect: (key: string, id: number, label: string) => void };

  test.each(['ar', 'en'] as const)('in %s only the amount is corrected', async (lang) => {
    useSession.setState({ lang });
    const r = await renderSheet(<CandidateEdit {...holiday} />);
    expect(r.getByLabelText(t('name', lang)).props.value).toBe(trStored('Vakantie', lang));
    expect(trStored('Vakantie', lang)).not.toBe('Vakantie');
    await fireEvent.changeText(r.getByLabelText(t('amount', lang)), '1300');
    await saveIn(r, lang);
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 15, label: 'Vakantie', amountCents: 130000 }));
  });

  test('in Arabic, by way of the category picker, dismissed and picked', async () => {
    useSession.setState({ lang: 'ar' });
    const first = await renderSheet(<CandidateEdit {...holiday} />);
    await fireEvent.press(first.getByText(t('change', 'ar')));
    picker().onDismiss();
    const second = await reopened();
    expect(second.getByLabelText(t('name', 'ar')).props.value).toBe(trStored('Vakantie', 'ar'));
    await saveIn(second, 'ar');
    expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 15, label: 'Vakantie' }));
    await fireEvent.press(second.getByText(t('change', 'ar')));
    picker().onSelect('wonen', 11, 'Wonen');
    await saveIn(await reopened(), 'ar');
    expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 15, label: 'Vakantie', categoryId: 11 }));
  });

  test('a name the owner types is stored as typed, also by way of the category picker', async () => {
    useSession.setState({ lang: 'ar' });
    const r = await renderSheet(<CandidateEdit {...holiday} />);
    await fireEvent.changeText(r.getByLabelText(t('name', 'ar')), 'Texel');
    await saveIn(r, 'ar');
    expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 15, label: 'Texel' }));
    await fireEvent.press(r.getByText(t('change', 'ar')));
    picker().onDismiss();
    await saveIn(await reopened(), 'ar');
    expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 15, label: 'Texel' }));
  });

  test('an income: its sheet shows the stored name and saves it', async () => {
    useSession.setState({ lang: 'ar' });
    const r = await renderSheet(<IncomeEdit edit={{ id: 4, label: 'Vakantiegeld', amountCents: 196000, cadence: 'yearly', dayOfMonth: null, month: 5, isPrimary: false }} />);
    await fireEvent.changeText(r.getByLabelText(t('amount', 'ar')), '2000');
    await saveIn(r, 'ar');
    expect(mockSaveIncome).toHaveBeenLastCalledWith(expect.objectContaining({ id: 4, label: 'Vakantiegeld', amountCents: 200000 }));
  });
});

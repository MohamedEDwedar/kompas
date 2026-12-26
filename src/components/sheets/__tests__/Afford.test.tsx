import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { demoAffordView, type AffordFrame } from '@/data/demo/afford';
import type { AffordReady, AffordSplit } from '@/engine/afford';
import { useAffordView, type AffordState } from '@/hooks/useAfford';
import { localizeText } from '@/i18n';
import { sheetPropsFromPrototype, useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { Sheet } from '../../Sheet';
import { Afford } from '../Afford';

// Sheet/Afford (UI spec 5.12). The answers are those of the engine on the demo (hooks/__tests__/affordLines.test.ts); here: what the sheet shows of them, when it
// shows nothing, and what its buttons do.
const mockWish = jest.fn(async (_v: unknown) => 7), mockPlan = jest.fn(async (_v: unknown) => 8), mockBuy = jest.fn(async (_v: unknown) => ({ id: 9, wasWish: false, plan: null })), mockUndo = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useSaveAffordWish: () => ({ mutateAsync: mockWish }), useSavePlannedWish: () => ({ mutateAsync: mockPlan }), useBuy: () => ({ mutateAsync: mockBuy }), useUndoBought: () => ({ mutateAsync: mockUndo }),
}));
const mockPush = jest.fn(), mockSync = jest.fn(async (_t: string) => ({ steps: [{ name: 'bank', status: 'ok' }] }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/services/sync/appSync', () => ({ runAppSync: (t: string) => mockSync(t) }));
jest.mock('@/hooks/useAfford', () => ({ ...jest.requireActual('@/hooks/useAfford'), useAffordView: jest.fn() }));
jest.mock('@/lib/clock', () => { const NOW = new Date('2026-09-13T12:00:00+02:00'); return { ...jest.requireActual('@/lib/clock'), useClock: () => NOW }; });
const mockView = useAffordView as jest.Mock;

const renderSheet = (node: ReactNode) => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));
const retry = jest.fn();
const COUPLE: AffordSplit = { me: 'me', members: [{ id: 'me', splitIncomeCents: 330000 }, { id: 'sara', splitIncomeCents: null }] };
/** Real data that happens to be the demo's: the answer for the day the sheet asks about. */
const ready = (change: Partial<AffordReady> = {}, split: AffordSplit | null = null) => (on: string | null): AffordState => ({ status: 'ready', view: { ...(demoAffordView(on) as AffordReady), ...change }, split, retry });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'afford' }, toast: null });
  mockView.mockImplementation(ready());
});
afterEach(() => { jest.useRealTimers(); useSession.setState({ demo: false }); });
const pause = () => act(async () => { jest.advanceTimersByTime(600); });
type Screen = Awaited<ReturnType<typeof renderSheet>>;
const type = async (r: Screen, label: string, text: string) => { await act(async () => { fireEvent.changeText(r.getByLabelText(label), text); }); };
const press = async (r: Screen, label: string) => { await act(async () => { fireEvent.press(r.getByText(label)); }); };

describe('the frames, in the demo', () => {
  const html = readFileSync(join(process.cwd(), 'prototype/parts/areas/shell-sheets.html'), 'utf8').replace(/\r/g, '');
  const frames = [...html.matchAll(/<div class="sheet" id="(sh-afford[\w-]*)"/g)].map((m) => m[1]);
  test('there are twenty-one', () => expect(frames).toHaveLength(21));
  test.each(frames)('%s', async (id) => {
    useSession.setState({ demo: true });
    mockView.mockImplementation((on, frame) => jest.requireActual('@/hooks/useAfford').useAffordView(on, frame));
    const r = await renderSheet(<Afford {...(sheetPropsFromPrototype(id) as { frame?: AffordFrame } | undefined)} />);
    const at = html.indexOf(`id="${id}"`), sheet = html.slice(at, html.indexOf('</div>\n        </div>', html.indexOf('class="sticky', at)));
    const all = (re: RegExp) => [...sheet.matchAll(re)].map((m) => localizeText(m[1], 'en'));
    const buttons = all(/<button class="btn [^>]*>(.*?)<\/button>/g);
    const texts = [...all(/<label>(.*?)<\/label>/g), ...all(/<div class="word[^>]*>(.*?)<\/div>/g), ...all(/<p[^>]*>(.*?)<\/p>/g), ...all(/<div class="t-(?:meta|section)[^>]*>(.*?)<\/div>/g), ...all(/aria-pressed="\w+">(.*?)<\/button>/g), ...buttons];
    for (const text of texts) expect([text, r.queryAllByText(text).length]).toEqual([text, texts.filter((x) => x === text).length]); // "Your share" is a choice and a field
    for (const m of sheet.matchAll(/ value="(.*?)"/g)) expect(r.getByDisplayValue(m[1].replace(/\.(?=\d{3})/, ''))).toBeTruthy();
    if (!sheet.includes('class="word')) expect(r.queryByTestId('verdict')).toBeNull();
    for (const other of ['I bought it', 'Save as wish', 'Save as a savings goal'].filter((x) => !buttons.includes(x))) expect(r.queryByText(other)).toBeNull();
  });
  test('its buttons say what they do and write nothing', async () => {
    useSession.setState({ demo: true });
    const r = await renderSheet(<Afford />);
    await press(r, 'I bought it');
    expect(useOverlay.getState()).toMatchObject({ sheet: null, toast: { text: 'Taken off Left to spend', action: { label: 'Undo' } } });
    expect(mockBuy).not.toHaveBeenCalled();
  });
});

describe('typing', () => {
  test('nothing is filled in, nothing is answered and only Close is there, until there is an amount', async () => {
    const r = await renderSheet(<Afford />);
    expect([r.queryByTestId('verdict'), r.queryByText('I bought it')]).toEqual([null, null]);
    await type(r, 'How much?', '120');
    expect(r.getByText('Yes, you can.')).toBeTruthy(); // the amount alone is enough
    expect(r.getByText('Then €17 per day until payday.')).toBeTruthy();
    await pause();
    expect(r.getByText('I bought it')).toBeTruthy();
    for (const none of ['', '0', '-120', 'x']) {
      await type(r, 'How much?', none);
      expect(r.queryByTestId('verdict')).toBeNull();
    }
  });
  test('the answer follows every key; the button waits for a pause, and does nothing while it belongs to another answer', async () => {
    const r = await renderSheet(<Afford label="Headphones" amountText="24" />);
    expect(r.getByText('I bought it')).toBeTruthy();
    await type(r, 'How much?', '249');
    expect(r.getByText('Not yet.')).toBeTruthy();
    expect(r.getByText('I bought it')).toBeTruthy(); // still there, and off
    await press(r, 'I bought it');
    expect(mockBuy).not.toHaveBeenCalled();
    await pause();
    expect([r.queryByText('I bought it'), !!r.getByText('Save as wish')]).toEqual([null, true]);
  });
  test('the day: shown as it was read, with its year when that is another one; passed is today; too far or unreadable is no answer', async () => {
    const r = await renderSheet(<Afford label="Coat" amountText="350" />);
    await type(r, 'When? (optional)', 'in November');
    expect(r.getByText('Sun 1 Nov')).toBeTruthy();
    expect(mockView).toHaveBeenLastCalledWith('2026-11-01', undefined);
    expect(r.getByText('Then €26 per day in that period.')).toBeTruthy();
    await pause();
    expect([r.queryByText('I bought it'), !!r.getByText('Save as wish'), r.queryByText('Save it as a wish and we remind you when it fits.')]).toEqual([null, true, null]); // not bought yet: it is about November
    await type(r, 'When? (optional)', '2 Jan');
    expect(r.getByText('Sat 2 Jan 2027')).toBeTruthy();
    await type(r, 'When? (optional)', '1-9-2026');
    expect(r.getByText('That day has passed, so this is for today.')).toBeTruthy();
    await type(r, 'When? (optional)', 'nex');
    expect([r.queryByTestId('verdict'), r.queryByText(/could not read/)]).toEqual([null, null]); // half typed: no answer, and no reproach yet
    await pause();
    expect(r.getByText('We could not read that date. Try 12 Dec or next Saturday.')).toBeTruthy();
    await type(r, 'When? (optional)', '1-1-2029');
    await pause();
    expect([!!r.getByText('Choose a date within a year.'), r.queryByTestId('verdict')]).toEqual([true, null]);
  });
  test('another price shared from a shop while the sheet is open: it starts again', async () => {
    const node = (props: Parameters<typeof Afford>[0]) => withQueryClient(withSafeArea(<Sheet onClose={() => {}} instant><Afford {...props} /></Sheet>));
    const r = await render(node({ label: 'Shoes', amountText: '120' }));
    await type(r, 'When? (optional)', 'in November');
    await r.rerender(node({ label: 'Tent', amountText: '249' }));
    expect([!!r.getByDisplayValue('Tent'), !!r.getByDisplayValue('249'), r.queryByText('Sun 1 Nov'), !!r.getByText('Not yet.')]).toEqual([true, true, null, true]);
  });
  test('without a household nothing can be shared', async () => {
    expect((await renderSheet(<Afford amountText="240" />)).queryByText('Shared with my partner')).toBeNull();
  });
  test('shared: half, by income, or your own part, which must be typed', async () => {
    mockView.mockImplementation(ready({}, COUPLE));
    const r = await renderSheet(<Afford amountText="240" />);
    await act(async () => { fireEvent.press(r.getByLabelText('Shared with my partner')); });
    expect(r.getByText('You pay €240.00 at the till, and €120.00 of it is your share.')).toBeTruthy();
    await press(r, 'By income');
    expect(r.getByText('Not every income is known, so the price is split equally.')).toBeTruthy();
    await press(r, 'Your share');
    expect(r.queryByTestId('verdict')).toBeNull();
    await type(r, 'Your share', '100');
    expect(r.getByText('You pay €240.00 at the till, and €100.00 of it is your share.')).toBeTruthy();
  });
});

describe('without figures there is no answer', () => {
  test('while they are read: the fields, no card, and nothing to press but Close', async () => {
    mockView.mockReturnValue({ status: 'loading', split: null, retry });
    const r = await renderSheet(<Afford label="Coat" amountText="120" />);
    await pause();
    expect([!!r.getByDisplayValue('120'), r.queryByTestId('verdict'), r.queryByText('I bought it')]).toEqual([true, null, null]);
  });
  test('read again after a change: the old answer goes at once', async () => {
    const r = await renderSheet(<Afford label="Coat" amountText="120" />);
    expect(r.getByText('Yes, you can.')).toBeTruthy();
    mockView.mockReturnValue({ status: 'loading', split: null, retry });
    await type(r, 'What is it?', 'Coats');
    expect(r.queryByTestId('verdict')).toBeNull();
    await press(r, 'I bought it');
    expect(mockBuy).not.toHaveBeenCalled();
  });
  test('could not be read: it says so, keeps what was typed, and tries again', async () => {
    mockView.mockReturnValue({ status: 'error', split: null, retry });
    const r = await renderSheet(<Afford label="Coat" amountText="120" />);
    expect([!!r.getByText('Kompas could not work this out. Try again.'), !!r.getByDisplayValue('120'), r.queryByTestId('verdict')]).toEqual([true, true, null]);
    await press(r, 'Try again');
    expect(retry).toHaveBeenCalledTimes(1);
  });
  test.each([
    ['none', 'Import bank statement', '/settings/sources/import'], ['ended', 'Reconnect', '/settings/sources/banks'],
  ] as const)('a balance that is too old (%s): the button goes there', async (bank, label, route) => {
    mockView.mockReturnValue({ status: 'ready', split: null, retry, view: { ready: false, missing: 'balance', balanceAsOf: '2026-09-04', account: 'bunq', bank, old: 1, total: 2 } });
    const r = await renderSheet(<Afford />);
    await press(r, label);
    expect(mockPush).toHaveBeenCalledWith(route);
    expect(useOverlay.getState().sheet).toBeNull();
  });
  test('a bank that can be read is read, once, and the sheet stays for the answer; over its limit it says so', async () => {
    mockView.mockReturnValue({ status: 'ready', split: null, retry, view: { ready: false, missing: 'balance', balanceAsOf: '2026-09-04', account: 'ABN AMRO', bank: 'live', old: 1, total: 2 } });
    mockSync.mockResolvedValueOnce({ steps: [{ name: 'bank', status: 'cap' }] });
    const r = await renderSheet(<Afford />);
    await press(r, 'Update now');
    expect(mockSync.mock.calls).toEqual([['manual']]);
    expect(useOverlay.getState()).toMatchObject({ sheet: { id: 'afford' }, toast: { text: 'Bank limit reached, again tomorrow' } });
    mockSync.mockRejectedValueOnce(new Error('disk'));
    await press(r, 'Update now');
    expect(useOverlay.getState()).toMatchObject({ sheet: { id: 'afford' }, toast: { text: 'Kompas could not work this out. Try again.' } });
    useOverlay.setState({ toast: null });
    mockSync.mockResolvedValueOnce({ steps: [{ name: 'bank', status: 'error' }] }); // without internet the sync ends by itself, and says so in its step
    await press(r, 'Update now');
    expect(useOverlay.getState()).toMatchObject({ sheet: { id: 'afford' }, toast: { text: 'Kompas could not work this out. Try again.' } });
  });
  test('no payday or income: the income sheet', async () => {
    mockView.mockReturnValue({ status: 'ready', split: null, retry, view: { ready: false, missing: 'income' } });
    const r = await renderSheet(<Afford />);
    expect(r.queryByLabelText('How much?')).toBeNull();
    await press(r, 'Add your income');
    expect(useOverlay.getState().sheet?.id).toBe('income');
  });
});

describe('the buttons', () => {
  test('I bought it: bought at once, and Undo brings it back', async () => {
    const r = await renderSheet(<Afford label="Sneakers" amountText="120" />);
    await press(r, 'I bought it');
    expect(mockBuy.mock.calls).toEqual([[{ label: 'Sneakers', amountCents: 12000, yourCents: null }]]);
    expect(useOverlay.getState().sheet).toBeNull();
    const { toast } = useOverlay.getState();
    expect([toast?.text, toast?.action?.label]).toEqual(['Taken off Left to spend', 'Undo']);
    await act(async () => { toast!.action!.onPress(); });
    expect(mockUndo.mock.calls).toEqual([[{ id: 9, wasWish: false, plan: null }]]);
    expect(useOverlay.getState().toast).toBeNull();
  });
  test('Save as wish: the whole price, your part, and the day it fits; two taps save one', async () => {
    mockView.mockImplementation(ready({}, COUPLE));
    const r = await renderSheet(<Afford label=" Headphones " amountText="600" />);
    await act(async () => { fireEvent.press(r.getByLabelText('Shared with my partner')); });
    await pause();
    expect(r.getByText('Save it as a wish and we remind you when it fits.')).toBeTruthy();
    await act(async () => { const b = r.getByText('Save as wish'); fireEvent.press(b); fireEvent.press(b); });
    expect(mockWish.mock.calls).toEqual([[{ label: 'Headphones', amountCents: 60000, yourCents: 30000, from: { answer: 'notYet', fitsOn: '2026-10-24', day: '2026-09-13' } }]]);
    expect(useOverlay.getState()).toMatchObject({ sheet: null, toast: { text: 'Saved as a wish' } });
  });
  test('and it stands on every answer (C-64): yes, yes for a later day, no with a plan and without one, the income not in', async () => {
    const saved = async (props: Parameters<typeof Afford>[0], when?: string) => {
      const r = await renderSheet(<Afford {...props} />);
      if (when) await type(r, 'When? (optional)', when);
      await pause();
      await press(r, 'Save as wish');
      expect(useOverlay.getState().toast?.text).toBe('Saved as a wish');
      await r.unmount();
      useOverlay.setState({ sheet: { id: 'afford' }, toast: null });
      return (mockWish.mock.calls.at(-1)![0] as { from: unknown }).from;
    };
    expect(await saved({ label: 'Sneakers', amountText: '120' })).toEqual({ answer: 'yes', fitsOn: null, day: '2026-09-13' });
    expect(await saved({ label: 'Coat', amountText: '350' }, 'in November')).toEqual({ answer: 'yes', fitsOn: null, day: '2026-11-01' });
    expect(await saved({ label: 'Rome', amountText: '2000' })).toEqual({ answer: 'no', fitsOn: null, day: '2026-09-13' });
    expect(await saved({ label: 'Car', amountText: '60000' })).toEqual({ answer: 'no', fitsOn: null, day: '2026-09-13' });
    mockView.mockImplementation(ready({ ...(demoAffordView(null, 'income') as AffordReady) }));
    expect(await saved({ label: 'Sneakers', amountText: '120' })).toEqual({ answer: 'notYet', fitsOn: null, day: '2026-09-13' });
  });
  test('Save as a savings goal: the plan it names', async () => {
    const r = await renderSheet(<Afford label="Weekend in Rome" amountText="2000" />);
    await press(r, 'Save as a savings goal');
    expect(mockPlan.mock.calls).toEqual([[{ label: 'Weekend in Rome', fullCents: 200000, yourCents: 200000, plan: { perPeriodCents: 40000, periods: 5, lastCents: 40000, startsOn: '2026-09-24', readyOn: '2027-01-24' } }]]);
    expect(useOverlay.getState().toast?.text).toBe('Saved as a savings goal');
  });
  test('a name is asked for only then, and typing it takes the remark away', async () => {
    const r = await renderSheet(<Afford amountText="249" />);
    expect(r.queryByText('Enter a name.')).toBeNull();
    await type(r, 'What is it?', '  ');
    await press(r, 'Save as wish');
    expect([!!r.getByText('Enter a name.'), mockWish.mock.calls.length, useOverlay.getState().sheet?.id]).toEqual([true, 0, 'afford']);
    expect(useOverlay.getState().toast?.text).toBe('Enter a name.'); // the field can be out of sight, above a long answer
    await type(r, 'What is it?', 'Tent');
    expect(r.queryByText('Enter a name.')).toBeNull();
    await press(r, 'Save as wish');
    expect(mockWish).toHaveBeenCalledTimes(1);
  });
  test('when it cannot be saved the sheet stays, with what was typed', async () => {
    mockWish.mockRejectedValueOnce(new Error('disk'));
    const r = await renderSheet(<Afford label="Tent" amountText="249" />);
    await press(r, 'Save as wish');
    expect(useOverlay.getState()).toMatchObject({ sheet: { id: 'afford' }, toast: { text: "Couldn't save. Try again." } });
    await press(r, 'Save as wish');
    expect(mockWish).toHaveBeenCalledTimes(2);
  });
});

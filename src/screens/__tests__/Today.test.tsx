import { StyleSheet } from 'react-native';
import { render, fireEvent, act, within } from '@testing-library/react-native';
import { withQueryClient } from '@/test-utils/query';
import { color as palette } from '@theme';
import { Today } from '../Today';
import { useToday, type TodayModel } from '@/hooks/useToday';
import type { ComingUpRow } from '@/hooks/agendaRows';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { belowZero } from '@/i18n/compose';
import { digitAfterDot, rtlParts } from '@/test-utils/arabic';

// Today reads `useToday()` (react-query) directly; mock it so each test controls the model without a
// database. `expo-router`'s useRouter is only ever used inside onPress closures below, never called
// during render, so a bare stub is enough (same reasoning as TabBar's tests using fake navigation props).
const mockPush = jest.fn();
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: mockPush, navigate: mockNavigate }) }));
jest.mock('@/hooks/useToday', () => ({ useToday: jest.fn() }));
// The area header reads this hook for the Inbox bell's unread count —
// mocked the same way useToday is, since it hits react-query/the db and isn't what these tests assert on.
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 0 }));
// "Later" on the first-run bank banner stores a setting (Phase 1 Task 8).
const mockSetSetting = jest.fn(async () => undefined);
jest.mock('@/data/repos/settings', () => ({ setSetting: (...a: unknown[]) => mockSetSetting(...(a as [])) }));
jest.mock('@/data/db', () => ({ getDb: () => ({}) }));
// Coming up is the Agenda's own read (useComingUp has its own tests); a test gives its rows.
let mockNext: ComingUpRow[] = [];
jest.mock('@/hooks/useAgenda', () => ({ useComingUp: () => mockNext }));
let mockNoHousehold = false;
let mockLine: object | null = null;
jest.mock('@/hooks/useBalanceLine', () => ({ useBalanceLine: () => ({ line: mockLine, others: [{ name: 'Sara', hue: 'vers' }], noHousehold: mockNoHousehold }) }));
const mockUseToday = useToday as unknown as jest.Mock;
// Phase 5: pull-to-refresh runs a manual sync (the orchestrator has its own tests).
const mockRunSync = jest.fn(async (_t: string) => ({ startedAt: '', finishedAt: '', steps: [] as { name: string; status: string }[] }));
jest.mock('@/services/sync/appSync', () => {
  const { create } = require('zustand');
  return { runAppSync: (t: string) => mockRunSync(t), useSyncState: create(() => ({ running: false, last: null })) };
});

// A fully-populated "data" state model; each test overrides only what that state changes, mirroring
// buildToday's own real shapes (src/hooks/useToday.ts) so the screen never sees an impossible model.
function baseModel(overrides: Partial<TodayModel> = {}): TodayModel {
  return {
    setup: false,
    payday: 24,
    cycle: { start: '2026-08-24', end: '2026-09-23', days: 31, elapsed: 20, left: 11, nextPayday: '2026-09-24' },
    hero: { safeCents: 41230, perDayEuros: 23, negative: false },
    balance: { cents: 205255, asOf: '2026-09-12', accounts: 2 },
    fixed: { remainingCents: 115000, foundCents: 183000, next: { label: 'Huur', date: '2026-09-24', status: 'fine' } },
    liabilitiesCents: 41200,
    liabilitiesUnknown: false,
    unknownLiability: null,
    categories: [
      { categoryKey: 'boodschappen', label: 'Boodschappen', spentCents: 31200, limitCents: 48000 },
      { categoryKey: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 },
    ],
    explain: { incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableCents: 64270, instalmentsCents: 0, instalments: [], freeCents: 41230, perDayCents: 3748, days: 11 },
    rulers: [
      { categoryKey: 'boodschappen', label: 'Boodschappen', spentCents: 31200, limitCents: 48000, status: 'fine' },
      { categoryKey: 'uiteten', label: 'Uit eten', spentCents: 9600, limitCents: 9000, status: 'over' },
      { categoryKey: 'vervoer', label: 'Vervoer', spentCents: 2000, limitCents: 6000, status: 'fine' },
    ],
    latest: [
      { id: 1, name: 'Albert Heijn', merchantKey: 'albert heijn', searchHaystack: 'albert heijn', initials: 'AH', categoryKey: 'boodschappen', categoryLabel: 'Boodschappen', commitmentLabel: null, amountCents: -2450, income: false, dateLabel: 'gisteren', hasReceipt: false, receiptId: null, needsReview: false, refunded: false, accountShort: 'Betaal' },
    ],
    sync: { state: 'ok', text: 'bijgewerkt 14:02' },
    banners: [],
    showReview: false,
    setupChecklist: null,
    paydayBanner: false,
    daily: null,
    balanceSeries: [],
    liabilityParts: [],
    ...overrides,
  };
}

function renderState(state: string | null, model: TodayModel) {
  useSession.setState({ state, lang: 'en' });
  mockUseToday.mockReturnValue({ data: model });
  return render(withQueryClient(<Today />));
}

afterEach(() => { useSession.setState({ state: null, lang: 'en' }); mockPush.mockClear(); });

test('the quick actions are one button: Can I afford it?', async () => {
  const r = await renderState(null, baseModel());
  expect(r.getByText('Can I afford it?')).toBeTruthy();
  expect(r.queryByText('Wish')).toBeNull();
  expect(r.queryByText('Cash')).toBeNull();
  useOverlay.setState({ sheet: null });
  await act(async () => { fireEvent.press(r.getByText('Can I afford it?')); });
  expect(useOverlay.getState().sheet?.id).toBe('check');
});

describe('in a household', () => {
  beforeEach(() => { mockLine = { kind: 'owed', text: 'Sara owes you €86.40' }; });
  afterEach(() => { mockLine = null; useSession.setState({ demo: false }); });

  test('one line under "Can I afford it?" says who owes whom and opens Plan → Shared', async () => {
    const r = await renderState(null, baseModel());
    await act(async () => { fireEvent.press(r.getByText('Sara owes you €86.40')); });
    expect(mockPush).toHaveBeenCalledWith('/plan/shared');
  });
  test('also on payday and below zero; not in the first run and not without a payday, where nothing is counted yet', async () => {
    const shown = async (state: string | null, m: TodayModel) => !!(await renderState(state, m)).queryByTestId('balance-line');
    expect(await shown('payday', baseModel({ showReview: true }))).toBe(true);
    expect(await shown('negative', baseModel({ hero: { safeCents: -8410, perDayEuros: 0, negative: true } }))).toBe(true);
    expect(await shown('setup', setupModel())).toBe(false);
    expect(await shown('nopayday', baseModel({ paydayBanner: true, hero: null }))).toBe(false);
  });
  test('the demo shows it on the frames of a household only, each under its own name', async () => {
    useSession.setState({ demo: true });
    expect((await renderState(null, baseModel())).queryByTestId('balance-line')).toBeNull();
    const r = await renderState('sharedOwe', baseModel());
    expect([r.getByTestId('screen-today-shared-owe'), r.getByTestId('balance-line')]).toHaveLength(2);
  });
});

test('the hero says Left to spend, never Safe to spend', async () => {
  const r = await renderState(null, baseModel());
  expect(r.getByText('Left to spend')).toBeTruthy();
  expect(r.queryByText(/Safe to spend/i)).toBeNull();
});

test('the first run ends in one Add a source row that opens Settings → Sources', async () => {
  const r = await renderState('setup', setupModel());
  expect(r.getAllByText('Add a source')).toHaveLength(1);
  await act(async () => { fireEvent.press(r.getByText('Add a source')); });
  expect(mockPush).toHaveBeenCalledWith('/settings/sources');
});

test('the sync status is the last quiet line of every state, with the stored text', async () => {
  const r = await renderState(null, baseModel());
  expect(within(r.getByTestId('sync-line')).getByText('bijgewerkt 14:02')).toBeTruthy();
  const neg = await renderState('negative', baseModel({ hero: { safeCents: -8410, perDayEuros: 0, negative: true }, sync: { state: 'stale', text: 'not updated for 3 days' } }));
  expect(within(neg.getByTestId('sync-line')).getByText('not updated for 3 days')).toBeTruthy();
});


test('data state shows the figures card, budgets and latest transactions', async () => {
  const { getByTestId, getByText } = await renderState(null, baseModel());
  expect(getByTestId('screen-today')).toBeTruthy();
  expect(getByText('Balance')).toBeTruthy();
  expect(getByText('Budgets')).toBeTruthy();
  expect(getByText('Albert Heijn')).toBeTruthy();
});

// Decision 7.1: a provider with no known balance asks nothing; the Outstanding tile says so and Edit opens the sheet on that provider.
test('an unknown balance shows "balance unknown · Edit" in the Outstanding tile, and Edit opens the liability sheet', async () => {
  const unknown = { liabilityId: 2, label: 'Riverty', currentBalanceCents: 0, balanceSource: 'unknown' as const, instalmentCents: 4120, dueDay: 8, firstPaymentDate: '2026-09-08' };
  const wasDemo = useSession.getState().demo;
  useSession.setState({ demo: false });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  const { getByText } = await renderState(null, baseModel({ liabilitiesCents: 0, liabilitiesUnknown: true, unknownLiability: unknown }));
  await fireEvent.press(getByText('balance unknown · Edit'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'liability', props: unknown });
  useSession.setState({ demo: wasDemo });
});

test('an unknown balance has no track and no purchases line under it', async () => {
  const wasDemo = useSession.getState().demo;
  useSession.setState({ demo: true });
  const { getByText, queryByText } = await renderState(null, baseModel({ liabilitiesCents: 0, liabilitiesUnknown: true, liabilityParts: [{ name: 'Zalando', cents: 20600 }] }));
  expect(getByText('balance unknown · Edit')).toBeTruthy();
  expect(queryByText(/Zalando/)).toBeNull();
  useSession.setState({ demo: wasDemo });
});

// First-run checklist (kompas-ui-spec.md §5.1, 27 Sep 2026).
const CHECKLIST = {
  done: 1, total: 3, title: 'Set up Kompas', remaining: '2 steps to go', count: '1 of 3',
  steps: [
    { key: 'sources' as const, state: 'next' as const, title: 'Add a source', sub: 'Bank, statement, shop apps or e-mail', route: '/settings/sources' },
    { key: 'payday' as const, state: 'done' as const, title: 'Set your payday', value: '24th', sheet: 'income' as const },
    { key: 'backup' as const, state: 'open' as const, title: 'Set up a backup', sub: 'Required after 7 days', route: '/settings/backup' },
  ],
};
const setupModel = () => baseModel({ setup: true, payday: 24, cycle: null, hero: null, balance: null, rulers: [], banners: [], setupChecklist: CHECKLIST });

test('first run shows the welcome, the step ring and the checklist; no empty hero or budgets', async () => {
  const { getByTestId, getByText, queryByText } = await renderState('setup', setupModel());
  expect(getByTestId('screen-today-setup')).toBeTruthy();
  expect(getByText('Welcome to Kompas')).toBeTruthy();
  expect(getByText('2 steps to go')).toBeTruthy();
  expect(getByTestId('setup-ring', { includeHiddenElements: true })).toBeTruthy();
  expect(getByText('Set up Kompas')).toBeTruthy();
  expect(getByText('1 of 3')).toBeTruthy();
  expect(getByText('Bank, statement, shop apps or e-mail')).toBeTruthy();
  expect(getByText('24th')).toBeTruthy();
  expect(getByText('After you add a source, Left to spend and your budgets show here.')).toBeTruthy();
  expect(queryByText('Budgets')).toBeNull();
  expect(queryByText('Left to spend')).toBeNull();
  expect(queryByText('Balance')).toBeNull();
  expect(queryByText('Can I afford it?')).toBeNull();
});

// C8: an offer, not a step: outside the ring and the count, and gone once there is a household.
test('first run offers to share with a partner under the checklist, and opens the sheet with the ways to do it', async () => {
  mockNoHousehold = true;
  const r = await renderState('setup', setupModel());
  expect(r.getByText('Optional. No account needed.')).toBeTruthy();
  expect(r.getByText('1 of 3')).toBeTruthy();
  await fireEvent.press(r.getByText('Do you share costs with a partner?'));
  expect(useOverlay.getState().sheet?.id).toBe('share-pair');
  await r.unmount();
  mockNoHousehold = false;
  expect((await renderState('setup', setupModel())).queryByText('Do you share costs with a partner?')).toBeNull();
  mockNoHousehold = true;
  expect((await renderState(null, baseModel())).queryByText('Do you share costs with a partner?')).toBeNull(); // only on the first run
  mockNoHousehold = false;
});

test('first run: the next step is one row (no button); rows and done rows open their screen or sheet', async () => {
  const { getByText } = await renderState('setup', setupModel());
  await fireEvent.press(getByText('Set your payday'));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'income' }));
});

test('nopayday state has no budgets section and shows the set-your-payday link', async () => {
  const { getByTestId, getByText, queryByText } = await renderState(
    'nopayday',
    baseModel({ payday: null, cycle: null, hero: null, rulers: [], paydayBanner: true, banners: [] }),
  );
  expect(getByTestId('screen-today-nopayday')).toBeTruthy();
  expect(getByText('Set your payday')).toBeTruthy();
  expect(queryByText('Budgets')).toBeNull();
});

test('payday state has no review card and no figures card', async () => {
  const { getByTestId, getByText, queryByText } = await renderState(
    'payday',
    baseModel({ showReview: true, hero: { safeCents: 100500, perDayEuros: 32, negative: false }, banners: [] }),
  );
  expect(getByTestId('screen-today-payday')).toBeTruthy();
  expect(queryByText(/Weekly review/i)).toBeNull();
  expect(queryByText('Balance')).toBeNull();
});

test('negative state shows the below-zero meta and no Klarna row', async () => {
  const { getByTestId, getByText, queryByText } = await renderState(
    'negative',
    baseModel({ hero: { safeCents: -8410, perDayEuros: 0, negative: true }, banners: [] }),
  );
  expect(getByTestId('screen-today-negative')).toBeTruthy();
  expect(getByText(belowZero(8410, 'en'))).toBeTruthy();
  expect(queryByText('Klarna')).toBeNull();
});

// Redesign (prototype today.html, 24 Sep 2026): the sky, the flat hero with its CompassRing, figure tiles,
// DayBars and a 2 × 2 grid of CategoryTiles.
const H = { includeHiddenElements: true };

test('data state draws the sky, the hero ring, three figure tiles, DayBars and a tile per ruler', async () => {
  const daily = { valuesCents: [1000, 3000, 2000], totalCents: 6000, averageCents: 2000, allowanceCents: 2300 };
  const { getByTestId, getAllByTestId, getByText } = await renderState(null, baseModel({ daily, liabilityParts: [{ name: 'Zalando', cents: 10300 }, { name: 'Coolblue', cents: 30900 }] }));
  expect(getByTestId('sky', H)).toBeTruthy();
  expect(getByTestId('hero-ring', H)).toBeTruthy();
  expect(getAllByTestId('figure-tile')).toHaveLength(3);
  expect(getByTestId('day-bars')).toBeTruthy();
  expect(getAllByTestId('category-tile')).toHaveLength(3);
  expect(getByText('Klarna · Zalando €103 · Coolblue €309')).toBeTruthy();
  expect(getByText('11 days left')).toBeTruthy();
});

test('data state without a daily series has no DayBars', async () => {
  const { queryByTestId } = await renderState(null, baseModel());
  expect(queryByTestId('day-bars')).toBeNull();
});

test('nopayday state has no hero ring and two figure tiles', async () => {
  const { queryByTestId, getAllByTestId } = await renderState(
    'nopayday',
    baseModel({ payday: null, cycle: null, hero: null, rulers: [], paydayBanner: true, banners: [] }),
  );
  expect(queryByTestId('hero-ring', H)).toBeNull();
  expect(getAllByTestId('figure-tile')).toHaveLength(2);
});

test('negative state paints the negative sky', async () => {
  const { getByTestId } = await renderState('negative', baseModel({ hero: { safeCents: -8410, perDayEuros: 0, negative: true }, banners: [] }));
  expect(StyleSheet.flatten(getByTestId('screen-today-negative').props.style).backgroundColor).toBe(palette.light['hero-negative-1']);
  expect(getByTestId('sky', H)).toBeTruthy();
});

test('the sky ends 44 px under the hero, on first run too (the checklist card sits on it like the quick actions)', async () => {
  const layout = { nativeEvent: { layout: { x: 0, y: 300, width: 370, height: 104 } } };
  const data = await renderState(null, baseModel());
  await fireEvent(data.getByTestId('hero-slot'), 'layout', layout);
  expect(StyleSheet.flatten(data.getByTestId('sky', H).props.style).height).toBe(448);
  const setup = await renderState('setup', setupModel());
  await fireEvent(setup.getByTestId('hero-slot'), 'layout', layout);
  expect(StyleSheet.flatten(setup.getByTestId('sky', H).props.style).height).toBe(448);
});

// `.cat-grid{grid-template-columns:1fr 1fr}`: an odd last tile keeps half the width, it never stretches.
test('category tiles pair up in rows; an odd last tile keeps half the width', async () => {
  const { getAllByTestId } = await renderState(null, baseModel());
  const rows = getAllByTestId('category-row');
  expect(rows).toHaveLength(2);
  expect(rows[1].children).toHaveLength(2); // the third tile and a spacer
});

// `.fig .m` holds two spans, the amounts and the word "betaald": two wrap items 6 px apart, so a
// narrow tile wraps between them (nl, Windows visual gate) instead of inside one run of text.
test('the fixed-costs paid line is two separate items', async () => {
  const { getByText } = await renderState(null, baseModel());
  expect(getByText('€680 of €1,830')).toBeTruthy();
  expect(getByText('paid')).toBeTruthy();
});

test('outside demo "Later" on the bank banner stores its dismiss key', async () => {
  const bank = { tone: 'info' as const, title: 'Connect your bank', route: '/settings/sources/banks', action: 'Connect', mutedAction: 'Later', dismissKey: 'backupBannerDismissed' as const };
  const { getByText } = await renderState(null, baseModel({ setup: true, banners: [bank] }));
  await fireEvent.press(getByText('Later'));
  expect(mockSetSetting).toHaveBeenCalledWith({}, 'backupBannerDismissed', true);
});

describe('pull to refresh (Phase 5)', () => {
  const { useSyncState } = require('@/services/sync/appSync');
  const { useOverlay } = require('@/state/overlay');
  const refresh = (r: { getByTestId: (id: string) => { props: Record<string, any> } }) => r.getByTestId('tab-scroll').props.refreshControl.props;

  test('outside demo pulling runs a manual sync; the bank limit is said out loud', async () => {
    useSession.setState({ demo: false });
    mockRunSync.mockResolvedValueOnce({ startedAt: '', finishedAt: '', steps: [{ name: 'bank', status: 'cap' }] });
    const r = await renderState(null, baseModel());
    await act(async () => { await refresh(r).onRefresh(); });
    expect(mockRunSync).toHaveBeenCalledWith('manual');
    expect(useOverlay.getState().toast?.text).toBe('Bank limit reached, again tomorrow');
    useSession.setState({ demo: true });
  });

  test('while a sync runs the quiet last line says updating…', async () => {
    useSession.setState({ demo: false });
    useSyncState.setState({ running: true });
    const r = await renderState(null, baseModel());
    expect(within(r.getByTestId('sync-line')).getByText('updating…')).toBeTruthy();
    expect(refresh(r).refreshing).toBe(true);
    useSyncState.setState({ running: false });
    useSession.setState({ demo: true });
  });

  test('demo mode has no pull to refresh', async () => {
    useSession.setState({ demo: true });
    const r = await renderState(null, baseModel());
    expect(r.getByTestId('tab-scroll').props.refreshControl).toBeUndefined();
  });
});

// Clarity C6: the next three items of the Agenda, under the day bars and above Budgets.
describe('Coming up', () => {
  const daily = { valuesCents: [1000, 3000, 2000], totalCents: 6000, averageCents: 2000, allowanceCents: 2300 };
  const pay = (id: number, title: string): ComingUpRow => ({ key: `p${id}`, title, dateLabel: '24 Sep', time: null, amountText: '€1,150.00', certainty: 'certain', target: { type: 'commitment', id } });
  const ROWS: ComingUpRow[] = [pay(3, 'Odido'), { key: 't2', title: 'Tandarts — controle', dateLabel: '16 Sep', time: '10:30', amountText: null, certainty: null, taskId: 2 }, pay(1, 'Rent')];
  beforeEach(() => { mockNext = ROWS; useOverlay.setState({ sheet: null }); });
  afterEach(() => { mockNext = []; });

  test('after the day bars and before Budgets', async () => {
    const r = await renderState(null, baseModel({ daily }));
    const at = (s: string) => { const i = JSON.stringify(r.toJSON()).indexOf(s); expect(i).toBeGreaterThan(-1); return i; };
    const order = [at('"day-bars"'), at('Coming up'), at('Odido'), at('Tandarts — controle'), at('"Rent"'), at('"Budgets"')];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  test('a payment opens its own page, an appointment its sheet, All the Agenda', async () => {
    const r = await renderState(null, baseModel());
    await fireEvent.press(r.getByText('Odido'));
    expect(mockPush).toHaveBeenLastCalledWith('/plan/fixed/3');
    await fireEvent.press(r.getByText('Tandarts — controle'));
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'agenda-detail', props: { id: 2 } });
    expect(mockPush).toHaveBeenCalledTimes(1);
    await fireEvent.press(r.getAllByText('All')[0]);
    expect(mockNavigate).toHaveBeenCalledWith('/agenda'); // an area root is gone to, as the menu does
  });

  test('on payday right after the hero, and below zero after the figures', async () => {
    const payday = await renderState('payday', baseModel({ showReview: true, hero: { safeCents: 100500, perDayEuros: 32, negative: false } }));
    expect(payday.getByText('Coming up')).toBeTruthy();
    const neg = await renderState('negative', baseModel({ hero: { safeCents: -8410, perDayEuros: 0, negative: true } }));
    const order = JSON.stringify(neg.toJSON());
    expect(order.indexOf('Coming up')).toBeGreaterThan(order.indexOf('"Balance"'));
    expect(order.indexOf('Coming up')).toBeLessThan(order.indexOf('"Budgets"'));
  });

  test('not in the first run and not without a payday', async () => {
    expect((await renderState('setup', setupModel())).queryByText('Coming up')).toBeNull();
    const noPayday = await renderState('nopayday', baseModel({ payday: null, cycle: null, hero: null, rulers: [], paydayBanner: true }));
    expect(noPayday.queryByText('Coming up')).toBeNull();
    expect(noPayday.queryByText('Odido')).toBeNull();
  });

  test('nothing ahead: no block', async () => {
    mockNext = [];
    expect((await renderState(null, baseModel())).queryByText('Coming up')).toBeNull();
  });
});

// In Arabic on a phone the running text broke between a shop and its amount, and the amount then stood beside the next shop.
test.each([['en', 'Klarna · Zalando\u00a0€103 · bol.com Plaza\u00a0€309'], ['nl', 'Klarna · Zalando\u00a0€\u00a0103 · bol.com Plaza\u00a0€\u00a0309']] as const)('Outstanding in %s breaks between two shops, never between a shop and its amount', async (lang, text) => {
  useSession.setState({ state: null, lang });
  mockUseToday.mockReturnValue({ data: baseModel({ liabilityParts: [{ name: 'Zalando', cents: 10300 }, { name: 'bol.com Plaza', cents: 30900 }] }) });
  const { getByText } = await render(withQueryClient(<Today />));
  expect(getByText(text, { normalizer: (x) => x })).toBeTruthy();
});

// Android takes a line's direction from its first letter: "Klarna · Zalando € 103 · …" ran left to right in Arabic, and the dot stood beside
// the digits of 103. The Arabic zero is a dot, so that read as 1030.
test('Outstanding in Arabic is a right-to-left line, each shop one piece with its amount', async () => {
  useSession.setState({ state: null, lang: 'ar' });
  mockUseToday.mockReturnValue({ data: baseModel({ liabilityParts: [{ name: 'Zalando', cents: 10300 }, { name: 'bol.com Plaza', cents: 30900 }] }) });
  const { getByText } = await render(withQueryClient(<Today />));
  const line = [getByText(/Zalando/, { normalizer: (x) => x }).props.children].flat().join('');
  expect(rtlParts(line)).toEqual(['Klarna', 'Zalando\u00a0\u2066\u061c١٠٣\u00a0يورو\u2069', 'bol.com Plaza\u00a0\u2066\u061c٣٠٩\u00a0يورو\u2069']);
  expect(digitAfterDot(line)).toBe(false);
});

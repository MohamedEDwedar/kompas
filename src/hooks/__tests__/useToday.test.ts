import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { buildToday, useToday, type TodayInput } from '../useToday';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { expectedOn, notUpdatedSince, updatedAt } from '@/i18n/compose';
import { t } from '@/i18n';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { settings } from '@/data/schema';
import { seedDemo } from '@/data/demo/seed';
import { useSession } from '@/state/session';
import type { Db } from '@/data/db';
import * as cycleModule from '@/engine/cycle';
import { fixtureViews } from './views';
import { DEMO_INSTALMENTS } from '@/data/demo/liabilities';
import { DEMO_LEFT_PARTS } from '@/data/demo/shared';

// The hook-level tests below run useToday against a real seeded database (same migrations as the app).
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

const base = (): TodayInput => ({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl', dailyCents: [], balanceSeries: [], liabilityParts: [] });

test('buildToday reproduces the Today reference figures', () => {
  const m = buildToday(base());
  expect(m.hero?.safeCents).toBe(41230);
  expect(m.cycle?.left).toBe(11);
  // HeroExplain's breakdown (Task 8): the same figures safeToSpend() already combines into `hero`.
  expect(m.explain).toEqual({ incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableCents: 64270, instalmentsCents: 0, instalments: [], freeCents: 41230, perDayCents: 3748, days: 11 });
  expect(m.categories.find((c) => c.categoryKey === 'kleding')).toEqual({ categoryKey: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 });
  // The redesigned Today shows four CategoryTiles (prototype today.html, 24 Sep 2026).
  expect(m.rulers.map((r) => [r.categoryKey, r.status])).toEqual([['boodschappen', 'fine'], ['uiteten', 'over'], ['vervoer', 'fine'], ['kleding', 'fine']]);
  expect(m.latest).toHaveLength(2);
});

// buildToday must never read the session store itself — sync.text (like every other translated string on
// the model) comes only from the `lang` argument it was called with (ruling H: 12:02Z -> 14:02 local).
test('buildToday resolves sync.text from its lang argument, not the session store', () => {
  expect(buildToday(base()).sync.text).toBe(updatedAt('14:02', 'nl'));
  expect(buildToday({ ...base(), lang: 'en' }).sync.text).toBe(updatedAt('14:02', 'en'));
});

test('no payday (no cycle): no hero, explain or rulers, but the fixed-cost total is still found', () => {
  const m = buildToday({ ...base(), payday: null, cycle: null, state: 'nopayday' });
  expect([m.hero, m.explain, m.cycle]).toEqual([null, null, null]);
  expect(m.rulers).toEqual([]);
  expect(m.fixed.foundCents).toBe(183000);
  expect(m.paydayBanner).toBe(true);
  expect(m.banners.map((b) => [b.tone, b.sheet])).toEqual([['info', 'income']]);
});

test('a negative free amount marks the hero negative and the banners explain why', () => {
  const m = buildToday({ ...base(), incomeCents: 0, state: 'negative' });
  expect(m.hero?.negative).toBe(true);
  expect(m.hero!.safeCents).toBeLessThan(0);
  expect(m.banners.map((b) => b.tone)).toEqual(['over', 'tight']);
  expect(m.banners[0].sub).toBe(expectedOn('24 Sep', 'nl'));
  expect(m.banners[1].route).toBe('/settings/diagnostics');
});

test('setup shows the checklist instead of banners; payday shows the brand banner, the review and the spinner', () => {
  const setup = buildToday({ ...base(), state: 'setup' });
  expect(setup.setup).toBe(true);
  expect(setup.banners).toEqual([]);
  expect(setup.setupChecklist?.steps.map((s) => [s.key, s.state])).toEqual([['sources', 'next'], ['payday', 'done'], ['backup', 'open']]);
  const payday = buildToday({ ...base(), state: 'payday' });
  expect(payday.banners.map((b) => b.tone)).toEqual(['info', 'brand']);
  expect(payday.showReview).toBe(true);
  expect(payday.sync.state).toBe('syncing');
});

test('sync: never synced, and stale after more than 24 hours', () => {
  expect(buildToday({ ...base(), lastSyncAt: null }).sync.state).toBe('never');
  const stale = buildToday({ ...base(), lastSyncAt: '2026-09-10T08:00:00.000Z' });
  expect(stale.sync).toEqual({ state: 'stale', text: notUpdatedSince(3, 'nl') });
});

test('the next fixed cost is "over" with the shortfall when the balance cannot cover it', () => {
  const m = buildToday({ ...base(), balance: { cents: 100000, asOf: '2026-09-12', accounts: 2 } });
  expect(m.fixed.next).toEqual({ label: 'Huur', date: '2026-09-24', status: 'over', shortCents: 15000 });
  expect(buildToday(base()).fixed.next?.status).toBe('fine');
});

describe('useToday against a seeded database', () => {
  function renderToday() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
    return renderHook(() => useToday(), { wrapper });
  }
  beforeEach(async () => {
    mockDb = makeTestDb().db;
    await seedDemo(mockDb, null);
    useSession.setState({ demo: true, state: null, lang: 'nl' });
  });
  afterAll(() => useSession.setState({ demo: false, state: null, lang: 'en' }));

  test('computes the same model buildToday gives for the fixture views, computing the cycle once', async () => {
    const cycleFor = jest.spyOn(cycleModule, 'cycleFor');
    const { result } = await renderToday();
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(cycleFor).toHaveBeenCalledTimes(1);
    cycleFor.mockRestore();
    const m = result.current.data!;
    // The demo's Today subtracts the Klarna instalment, as the prototype does: 3300 − 1830 − 165 − 250 − 642,70 − 103 = € 309,30, € 28 a day.
    const expected = buildToday({ ...base(), instalmentsDueCents: 10300, instalments: DEMO_INSTALMENTS, leftTerms: { fixedCents: 183000, setAsideCents: 16500, ...DEMO_LEFT_PARTS } });
    expect(m.hero).toEqual({ safeCents: 30930, perDayEuros: 28, negative: false });
    expect(m.hero).toEqual(expected.hero);
    expect(m.explain).toEqual(expected.explain);
    expect(m.cycle).toEqual(expected.cycle);
    expect(m.fixed).toEqual(expected.fixed);
    expect(m.rulers).toEqual(expected.rulers);
    expect(m.balance).toEqual(expected.balance);
  });

  // The prototype's unknown frame: the Outstanding tile has no amount, no track and no purchases line.
  test('the demo outstanding-unknown state has no purchase parts', async () => {
    useSession.setState({ state: 'outstanding-unknown' });
    const { result } = await renderToday();
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data!.liabilityParts).toEqual([]);
    expect(result.current.data!.liabilitiesUnknown).toBe(true);
  });

  // The Today-Negative frame: balance 940,00 against the rent of 1.150 is 210 short.
  test('the demo negative state is 210 short for the rent', async () => {
    mockDb = makeTestDb().db;
    await seedDemo(mockDb, 'negative');
    useSession.setState({ state: 'negative' });
    const { result } = await renderToday();
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data!.fixed.next).toMatchObject({ label: 'Huur', status: 'over', shortCents: 21000 });
  });

  test('with no payday setting: no cycle or hero, and the fixed total over a same-day window', async () => {
    await mockDb.delete(settings).where(eq(settings.key, 'payday'));
    const { result } = await renderToday();
    await waitFor(() => expect(result.current.data).toBeDefined());
    const m = result.current.data!;
    expect([m.payday, m.cycle, m.hero, m.explain]).toEqual([null, null, null, null]);
    expect(m.fixed.foundCents).toBe(183000);
    expect(m.rulers).toEqual([]);
  });
});

test('buildToday turns the per-day series into DayBars totals with the hero allowance', () => {
  const m = buildToday({ ...base(), dailyCents: [1000, 3000, 2000] });
  expect(m.daily).toEqual({ valuesCents: [1000, 3000, 2000], totalCents: 6000, averageCents: 2000, allowanceCents: m.hero!.perDayEuros * 100 });
});

test('buildToday has no DayBars without a daily series', () => {
  expect(buildToday(base()).daily).toBeNull();
});

// Phase 1 Task 8: the first-run bank banner stays until Phase 5 links a bank, unless the owner said "Later".
// First-run checklist (kompas-ui-spec.md §5.1, 27 Sep 2026): one card instead of the stacked banners.
test('first run: import is the next step; payday, backup and bank show done with their value once set', () => {
  const first = { ...base(), demo: false, latest: [], payday: null, cycle: null, backup: { set: false, days: 0, dismissed: false } };
  const m = buildToday(first);
  expect(m.banners).toEqual([]);
  expect(m.setupChecklist).toEqual({
    done: 0, total: 3, title: 'Kompas instellen', remaining: 'Nog 3 stappen', count: '0 van 3',
    steps: [
      { key: 'sources', state: 'next', title: t('add-a-source', 'nl'), sub: t('bank-statement-shop-apps-or-e-mail', 'nl'), route: '/settings/sources' },
      { key: 'payday', state: 'open', title: 'Salarisdag instellen', sheet: 'income' },
      { key: 'backup', state: 'open', title: 'Back-up instellen', sub: 'Na 7 dagen verplicht', route: '/settings/backup' },
    ],
  });
  const later = buildToday({ ...first, payday: 25, backup: { set: true, days: 0, dismissed: false }, bankConnected: 'ABN AMRO' });
  expect(later.setupChecklist?.steps.map((s) => [s.key, s.state, s.value])).toEqual([['sources', 'done', 'ABN AMRO'], ['payday', 'done', '25e'], ['backup', 'done', 'Aan']]);
  expect([later.setupChecklist?.done, later.setupChecklist?.remaining, later.setupChecklist?.count]).toEqual([3, 'Nog 0 stappen', '3 van 3']);
  const en = buildToday({ ...first, lang: 'en', payday: 25 });
  expect([en.setupChecklist?.remaining, en.setupChecklist?.count, en.setupChecklist?.steps[1].value]).toEqual(['2 steps to go', '1 of 3', '25th']);
});

test('web and demo have no backup step state to read: the step stays open', () => {
  expect(buildToday({ ...base(), demo: false, latest: [], payday: null, cycle: null, backup: null }).setupChecklist?.steps[2].state).toBe('open');
});

test('with data there is no checklist', () => {
  expect(buildToday(base()).setupChecklist).toBeNull();
});

// Phase 1 Task 10: first-run banner 6 (§5.1, §12 #16) — phone-only, until a folder and a passphrase are set.
test('backup banner: info with Later for the first 7 days, then tight without Later; gone once set up', () => {
  const backup = (b: TodayInput['backup']) => buildToday({ ...base(), backup: b }).banners.find((x) => x.route === '/settings/backup');
  expect(backup({ set: false, days: 2, dismissed: false })).toEqual({ tone: 'info', title: 'Stel een back-up in', sub: 'Na 7 dagen verplicht', route: '/settings/backup', action: 'Instellen', mutedAction: 'Later', dismissKey: 'backupBannerDismissed' });
  expect(backup({ set: false, days: 2, dismissed: true })).toBeUndefined();
  expect(backup({ set: false, days: 7, dismissed: true })).toEqual({ tone: 'tight', title: 'Stel een back-up in', sub: 'Na 7 dagen verplicht', route: '/settings/backup', action: 'Instellen' });
  expect(backup({ set: true, days: 30, dismissed: false })).toBeUndefined();
  expect(backup(null)).toBeUndefined();
});


test('payday set: no confirm banner (detected fixed costs are recorded in the plan at once)', () => {
  expect(buildToday({ ...base(), demo: false, state: null }).banners.map((b) => b.route)).not.toContain('/plan');
  expect(buildToday({ ...base(), demo: true, state: null }).banners).toEqual([]);
});

// Phase 6b Task 7 (§15.2): outside demo, the pay-yourself-first banner from the real payday nudge.
test('payday nudge: "Salaris ontvangen" banner that opens the bank app and is dismissed for this cycle', () => {
  const m = buildToday({ ...base(), demo: false, saveNudge: { cents: 25000, goal: 'Buffer', standingDay: 25 } });
  expect(m.banners[0]).toEqual({
    tone: 'brand', title: 'Inkomen ontvangen. Zet € 250 apart voor Buffer.', sub: 'Periodieke overboeking op de 25e',
    action: 'Open ABN AMRO', openBankApp: true, mutedAction: 'Gedaan', dismissKey: 'paydayBannerDismissed', dismissValue: m.cycle?.start,
  });
  expect(buildToday({ ...base(), lang: 'en', demo: false, saveNudge: { cents: 15000, goal: 'Buffer', standingDay: 1 } }).banners[0]).toMatchObject({ title: 'Income received. Set €150 aside for Buffer.', sub: 'Standing order on the 1st' });
  expect(buildToday({ ...base(), demo: false, saveNudge: null }).banners.find((b) => b.dismissKey === 'paydayBannerDismissed')).toBeUndefined();
});

// Clarity C3: the weekly-review card is gone; the payday layout flag stays for the demo's payday frame.
test('no review card (Weekly review is gone); the setup steps are sources, payday and backup', () => {
  const m = buildToday({ ...base(), demo: false, state: 'setup' });
  expect(m).not.toHaveProperty('reviewCard');
  expect(m.showReview).toBe(false);
  expect(m.setupChecklist?.steps.map((s) => s.key)).toEqual(['sources', 'payday', 'backup']);
});

// Auto-record: a payday found from the salary is recorded; Today says so in one quiet line and Change opens the payday setting.
test('a payday detected from the salary shows the quiet line with Change (opens the income sheet with the main income)', () => {
  const edit = { id: 4, label: 'Salary', amountCents: 330000, cadence: 'monthly' as const, dayOfMonth: 24, month: null, isPrimary: true };
  const en = buildToday({ ...base(), lang: 'en', demo: false, state: null, paydayDetected: { day: 24, edit } });
  expect(en.banners[0]).toEqual({ tone: 'info', title: 'Payday: the 24th, from your income', sheet: 'income', sheetProps: { edit }, action: 'Change' });
  expect(buildToday({ ...base(), lang: 'nl', demo: false, state: null, paydayDetected: { day: 24, edit } }).banners[0].title).toBe('Salarisdag: de 24e, uit je inkomen');
  expect(buildToday({ ...base(), lang: 'en', demo: false, state: null, paydayDetected: null }).banners.map((b) => b.title)).not.toContain('Payday: the 24th, from your income');
});

test('no salary found: the "Set your payday" prompt stays, without a Found line', () => {
  const m = buildToday({ ...base(), lang: 'en', payday: null, cycle: null, state: null });
  expect(m.banners[0]).toMatchObject({ title: 'Set your payday', sheet: 'income', action: 'Set up' });
  expect(m.banners[0].sub).toBeUndefined();
});

test('instalments due lower the hero and are listed in the explain; an unknown balance is flagged', () => {
  const instalments = [{ label: 'Klarna · bol.com', date: '2026-09-18', amountCents: 10300 }];
  const m = buildToday({ ...base(), instalmentsDueCents: 10300, instalments, liabilitiesUnknown: true });
  expect(m.hero?.safeCents).toBe(41230 - 10300);
  expect(m.explain).toMatchObject({ instalmentsCents: 10300, instalments, freeCents: 41230 - 10300 });
  expect(m.liabilitiesUnknown).toBe(true);
  expect(buildToday(base()).liabilitiesUnknown).toBe(false);
});

test('a member\'s monthly payment that is in the plan as income: a banner with one button to where it is answered, and a line in the explanation, in no figure (G-4)', () => {
  const asked = (over: object = {}) => [{ kind: 'income' as const, id: 1, label: 'S. Example', amountCents: 50000, cadence: 'monthly', members: [{ id: 's', name: 'Sara' }], ...over }];
  const plain = buildToday({ ...base(), lang: 'en' });
  const m = buildToday({ ...base(), lang: 'en', asked: asked() });
  const banner = m.banners.find((b) => b.route === '/plan/shared');
  expect(banner).toMatchObject({ title: '€500 a month from ⁨Sara⁩ is in your plan as income', sub: 'Not in Left to spend until you choose.', action: 'Choose' });
  expect(m.explain).toEqual({ ...plain.explain, asked: [{ name: 'Sara', cents: 50000 }] });
  expect(plain.banners.some((b) => b.route === '/plan/shared')).toBe(false);
  const title = (over: object) => buildToday({ ...base(), lang: 'nl', asked: asked(over) }).banners.find((b) => b.route === '/plan/shared')!.title;
  expect(title({ cadence: 'yearly', amountCents: 49550 })).toBe('€ 495,50 van ⁨Sara⁩ staat in je plan als inkomen'); // cents only when there are any, and no "a month"
});

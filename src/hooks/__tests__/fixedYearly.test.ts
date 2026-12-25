import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { fixture } from '@/data/demo/fixture';
import { seedDemo } from '@/data/demo/seed';
import { currentCycle, loadCycleInputs } from '@/data/repos/engineInputs';
import { upsertAccount } from '@/data/repos/import';
import { setSetting } from '@/data/repos/settings';
import { categories, commitments, shareHousehold, shareMembers, shareSplits, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { cycleQuantities } from '@/engine/budget';
import { DEMO_NOW } from '@/lib/clock';
import { formatCents } from '@/lib/money';
import { setAsideMonthly, yearlyInMonth } from '@/i18n/compose';
import { rtlParts } from '@/test-utils/arabic';
import { useSession } from '@/state/session';
import { testQueryClient, withQueryClient } from '@/test-utils/query';
import { buildFixed, useFixed, type FixedModel } from '../useFixed';
import { buildFixedDetail, useFixedDetail, type FixedDetailModel } from '../useFixedDetail';
import type { CommitmentDetail } from '../useFixed';
import { fixtureViews } from './views';

// Clarity C6: quarterly and yearly costs on Fixed costs (Screen/PlanFixed-Yearly) and on their own page (Screen/PlanFixedDetail-Yearly, -NoMonth).
const NOW = new Date('2026-09-13T12:00:00+02:00'); // the period 24 Aug – 23 Sep
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => new Date('2026-09-13T12:00:00+02:00') }));
afterEach(() => useSession.setState({ lang: 'en', demo: false, state: null }));

async function read<T>(hook: () => { data?: T | undefined }): Promise<T> {
  const client = testQueryClient();
  const { result, unmount } = await renderHook(hook, { wrapper: ({ children }: { children: ReactNode }) => withQueryClient(children, client) });
  await waitFor(() => expect(result.current.data).toBeDefined());
  const data = result.current.data as T;
  await unmount();
  return data;
}
const rowsOf = (m: FixedModel) => m.yearly.map((r) => [r.label, r.cadenceLabel, r.amountCents, r.status.text, r.status.tone]);

describe('the demo (the frame)', () => {
  const build = (lang: 'en' | 'nl' | 'ar') => buildFixed({ ...fixtureViews(fixture), now: DEMO_NOW, lang });

  test('the next due month first, those without a known month last; what is set aside, or the status of one that sets nothing aside', () => {
    const m = build('en');
    expect(m.yearlySummary).toBe('€165 per month set aside');
    expect(rowsOf(m)).toEqual([
      ['Health excess', 'yearly, January', 38500, '€32 per month set aside', 'ink-2'],
      ['MOT & maintenance', 'yearly, April', 40000, '€33 per month set aside', 'ink-2'],
      ['Holiday', 'yearly, July', 120000, '€100 per month set aside', 'ink-2'],
      ['Municipality', 'quarterly', 9500, 'not seen for 2 periods', 'tight'],
      ['Brabant Water', 'quarterly', 2900, 'paid 5 Sep', 'ink-2'],
    ]);
    expect(m.yearly.map((r) => r.id)).toEqual([16, 17, 15, 4, 14]);
  });

  test('Dutch, and Arabic without an English word', () => {
    const nl = build('nl');
    expect(nl.yearlySummary).toBe('€ 165 per maand opzij');
    expect(rowsOf(nl)[0]).toEqual(['Eigen risico', 'jaarlijks, januari', 38500, '€ 32 per maand opzij', 'ink-2']);
    const ar = build('ar');
    for (const text of [ar.yearlySummary, ...ar.yearly.flatMap((r) => [r.cadenceLabel, r.status.text])]) expect(text).not.toMatch(/[a-z]/i);
  });

  test('the other lists are as they were', () => {
    const m = build('en');
    expect(m.groups.flatMap((g) => g.rows.map((r) => r.id))).toEqual([1, 2, 4, 7, 5, 6, 3, 8, 9, 10]);
  });
});

async function world() {
  const { db } = makeTestDb();
  mockDb = db;
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const accountId = await upsertAccount(db, { iban: 'NL00TEST0000000001', provider: 'camt', currency: 'EUR' });
  const cost = async (label: string, amountCents: number, o: Partial<typeof commitments.$inferInsert> = {}) =>
    (await db.insert(commitments).values({ label, amountCents, cadence: 'yearly', dueDay: 1, categoryId: cat.overig, confirmed: 1, active: 1, ...o }).returning({ id: commitments.id }))[0].id;
  const paid = (commitmentId: number, bookingDate: string, cents: number) =>
    db.insert(transactions).values({ accountId, bookingDate, amountCents: -cents, descriptionRaw: `t${commitmentId}`, merchantKey: `name:t${commitmentId}`, categoryId: cat.overig, source: 'camt', dedupeHash: `h${commitmentId}${bookingDate}`, createdAt: 't', commitmentId });
  return { db, cost, paid };
}
async function household(db: Db) {
  await db.insert(shareHousehold).values({ id: 'h', name: 'Home', myMemberId: 'me', createdAt: 't' });
  for (const id of ['me', 'other']) await db.insert(shareMembers).values({ id, name: id, color: 'brand', publicKey: 'AAAA', joinedAt: '2026-01-01T09:00:00.000Z' });
}

describe('real data', () => {
  test('what is set aside adds up to the term of Today; a cost that sets nothing aside shows when it is due or was paid, never "not seen"', async () => {
    const { db, cost, paid } = await world();
    await cost('Vakantie', 120000, { dueMonth: 7, merchantKey: 'calendar:vakantie', detectedJson: '{"origin":"provision"}' });
    await cost('Waterbedrijf', 9000, { cadence: 'quarterly', dueDay: 5, dueMonth: 1, merchantKey: 'name:WATER', detectedJson: '{"seen":4,"lastSeen":"2026-07-05"}' });
    const insured = await cost('Brandpolis', 36000, { dueDay: 3, dueMonth: 9, reserveCents: 0, merchantKey: 'name:BRANDPOLIS', detectedJson: '{"seen":3,"lastSeen":"2025-09-03"}' });
    await paid(insured, '2026-09-04', 36000);
    await cost('Belasting', 24000, { dueDay: 28, dueMonth: 2, reserveCents: 0 });
    await cost('Rijbewijs', 6000, { dueDay: 15, dueMonth: 9, reserveCents: 0 });
    await cost('Kluis', 12000, { dueDay: null, dueMonth: null });
    await cost('Oud contract', 60000, { dueMonth: 3, endDate: '2026-01-31' });
    await cost('Huur', 100000, { cadence: 'monthly', dueDay: 24 });
    await household(db);
    await db.insert(shareSplits).values({ kind: 'commitment', shareId: 's1', payerId: 'other', label: 'Alarm', amountCents: 6000, cadence: 'quarterly', dueDay: 22, dueMonth: 11, mode: 'equal', since: '2026-02-01', categoryKey: 'wonen' });
    const m = await read(useFixed);
    expect(rowsOf(m)).toEqual([
      ['Rijbewijs', 'yearly, September', 6000, 'expected 15 Sep', 'ink-2'],
      ['Waterbedrijf', 'quarterly', 9000, '€30 per month set aside', 'ink-2'],
      ['Alarm', 'quarterly', 6000, '€10 per month set aside', 'ink-2'], // your half
      ['Belasting', 'yearly, February', 24000, 'expected 28 Feb', 'ink-2'],
      ['Holiday', 'yearly, July', 120000, '€100 per month set aside', 'ink-2'],
      ['Brandpolis', 'yearly, September', 36000, 'paid 4 Sep', 'ink-2'], // next in September 2027
      ['Oud contract', 'yearly, March', 60000, '', 'ink-2'], // over: due no more
      ['Kluis', 'yearly', 12000, '€10 per month set aside', 'ink-2'], // no month known
    ]);
    const q = cycleQuantities(await loadCycleInputs(db, (await currentCycle(db, NOW)).cycle));
    expect(q.setAsideCents).toBe(10000 + 3000 + 1000 + 1000);
    expect(m.yearlySummary).toBe(setAsideMonthly(formatCents(q.setAsideCents, { lang: 'en', whole: true }), 'en'));
    expect(m.yearly.find((r) => r.label === 'Alarm')!.share).toMatchObject({ cents: 3000 });
    // Under All a quarterly or yearly cost says when it is due next, too.
    const all = Object.fromEntries(m.groups.flatMap((g) => g.rows).map((r) => [r.label, r.status.text]));
    expect(all).toMatchObject({ Waterbedrijf: 'expected 5 Oct', Holiday: 'expected 1 Jul', Brandpolis: 'paid 4 Sep', Kluis: '' });
  });

  // T12-g: the heading is Today's own term, not a second sum over the rows. An unconfirmed cost is listed, and nothing is set aside for it yet.
  test('the heading counts what Left to spend counts', async () => {
    const { db, cost } = await world();
    await cost('Vakantie', 120000, { dueMonth: 7 });
    await cost('Voorstel', 60000, { dueMonth: 3, confirmed: 0 });
    const q = cycleQuantities(await loadCycleInputs(db, (await currentCycle(db, NOW)).cycle));
    expect(q.setAsideCents).toBe(10000);
    const m = await read(useFixed);
    expect(m.yearly.map((r) => r.id)).toHaveLength(2);
    expect(m.yearlySummary).toBe(setAsideMonthly(formatCents(10000, { lang: 'en', whole: true }), 'en'));
  });

  // Ruling F-3: one interval and the 14 days a bill may be late, and the bank has not shown it: the owner sees that it stopped, in both lists and on its page.
  test('a bill that stopped says for how many periods it was not seen, before what is set aside', async () => {
    const { cost, paid } = await world();
    const bank = (name: string, lastSeen: string, o: Partial<typeof commitments.$inferInsert> = {}) => cost(name, 24000, { merchantKey: `name:${name}`, detectedJson: JSON.stringify({ seen: 3, lastSeen }), dueDay: 1, dueMonth: 11, ...o });
    const QUARTER = { cadence: 'quarterly', amountCents: 8700 } as const;
    const stopped = await bank('Oud water', '2023-11-10', QUARTER);
    const nomonth = await bank('Oud gas', '2026-05-30', { ...QUARTER, dueMonth: null }); // 106 days ago is 30 May
    await bank('Net water', '2026-05-29', QUARTER); // 107
    const yearly = await bank('Oude polis', '2025-08-28'); // 381
    await bank('Brandpolis', '2025-08-29', { dueMonth: 9, dueDay: 14 }); // 380: it may still come
    await bank('Opgezegd', '2023-11-10', { endDate: '2024-01-01' }); // over: it is due no more
    await cost('Zelf getypt', 24000, { dueMonth: 11 });
    const back = await bank('Toch betaald', '2023-11-10', { ...QUARTER, dueMonth: 9, dueDay: 4 });
    await paid(back, '2026-09-04', 8700);
    const m = await read(useFixed);
    const line = (rows: { label: string; status: { text: string; tone: string } }[]) => Object.fromEntries(rows.map((r) => [r.label, [r.status.text, r.status.tone]]));
    const list = line(m.yearly);
    expect(list).toMatchObject({
      'Oud water': ['not seen for 34 periods', 'tight'], 'Oud gas': ['€29 per month set aside', 'ink-2'], 'Net water': ['not seen for 3 periods', 'tight'],
      'Oude polis': ['not seen for 12 periods', 'tight'], Brandpolis: ['€20 per month set aside', 'ink-2'], Opgezegd: ['', 'ink-2'], 'Zelf getypt': ['€20 per month set aside', 'ink-2'], 'Toch betaald': ['€29 per month set aside', 'ink-2'],
    });
    expect(line(m.groups.flatMap((g) => g.rows))).toMatchObject({ 'Oud water': ['not seen for 34 periods', 'tight'], 'Oude polis': ['not seen for 12 periods', 'tight'], 'Toch betaald': ['paid 4 Sep', 'ink-2'] });
    expect((await read(() => useFixedDetail(stopped)))!.status).toEqual({ text: 'not seen for 34 periods', tone: 'tight' });
    expect((await read(() => useFixedDetail(yearly)))!.status.text).toBe('not seen for 12 periods');
    expect((await read(() => useFixedDetail(nomonth)))!.status.text).toBe('');
    expect((await read(() => useFixedDetail(back)))!.status).toEqual({ text: 'paid 4 Sep', tone: 'fine' });
    // It is still set aside for: only the owner knows whether it is over.
    expect(m.yearlySummary).toBe('€176 per month set aside');
  });

  // Ruling W-1: the detector notes a day only for a series it recognises, so a cost marked by hand keeps the day of that one payment. Who reads "not seen" may delete a bill that is still paid.
  test('a bill whose debits are linked is seen on the newest of them, also when the detector does not find it', async () => {
    const { cost, paid } = await world();
    const marked = (label: string, lastSeen: string, o: Partial<typeof commitments.$inferInsert> = {}) =>
      cost(label, 8700, { cadence: 'quarterly', dueDay: 28, dueMonth: 3, merchantKey: `name:${label}`, detectedJson: JSON.stringify({ seen: 1, lastSeen, sure: false, manual: true, edited: true }), ...o });
    const byUse = await marked('Water by use', '2026-03-10');
    await paid(byUse, '2026-03-10', 7100);
    await paid(byUse, '2026-06-08', 10200); // 97 days ago
    const yearly = await marked('Keuring', '2025-03-01', { cadence: 'yearly', amountCents: 24000 });
    await paid(yearly, '2026-03-02', 24000);
    const stopped = await marked('Oud water', '2025-01-10');
    await paid(stopped, '2025-04-10', 8700);
    await paid(stopped, '2026-08-20', -8700); // money back is no payment
    const m = await read(useFixed);
    expect(Object.fromEntries(m.yearly.map((r) => [r.label, r.status.text]))).toEqual({ 'Water by use': '€29 per month set aside', Keuring: '€20 per month set aside', 'Oud water': 'not seen for 17 periods' });
    expect((await read(() => useFixedDetail(byUse)))!.status.text).toBe('');
    expect((await read(() => useFixedDetail(yearly)))!.status.text).toBe('');
    expect((await read(() => useFixedDetail(stopped)))!.status.text).toBe('not seen for 17 periods');
  });

  test('the demo, read from its database, keeps the days of the frame', async () => {
    mockDb = makeTestDb().db;
    await seedDemo(mockDb, null);
    useSession.setState({ demo: true });
    expect((await read(useFixed)).yearly.map((r) => r.status.text)).toEqual(['€32 per month set aside', '€33 per month set aside', '€100 per month set aside', 'not seen for 2 periods', 'paid 5 Sep']);
  });

  test('a cost whose amount is unknown says so', async () => {
    const { cost } = await world();
    await cost('Polis', 0, { dueMonth: 3, amountUnknown: 1 });
    expect((await read(useFixed)).yearly[0].status).toEqual({ text: 'amount unknown · Edit', tone: 'tight' });
  });

  test('its own page: the month, what is set aside, no sharing while it is an estimate, edited or not; one that sets nothing aside is a bill like another', async () => {
    const { db, cost } = await world();
    await household(db);
    const estimate = await cost('Vakantie', 120000, { dueMonth: 7, merchantKey: 'calendar:vakantie', detectedJson: '{"origin":"provision"}' });
    const corrected = await cost('Kerst', 30000, { dueMonth: 12, merchantKey: 'calendar:sinterklaas-kerst', detectedJson: '{"origin":"provision","edited":true}' });
    const edited = await cost('Belasting', 24000, { dueMonth: 2, reserveCents: 0, merchantKey: 'calendar:gemeentelijke-belastingen', detectedJson: '{"origin":"provision","edited":true}' });
    const a = (await read(() => useFixedDetail(estimate))) as FixedDetailModel;
    expect(a).toMatchObject({ meta: 'yearly, July', yearly: { dueMonth: 'July', reserveCents: 10000, calculated: true }, household: null, bankSeen: false, status: { text: '' } });
    expect(a.candidate).toMatchObject({ cadence: 'yearly', month: 7 });
    expect(a.candidate.reserveCents ?? null).toBeNull(); // derived: the sheet's field is empty
    expect((await read(() => useFixedDetail(corrected)))!.household).toBeNull();
    const b = (await read(() => useFixedDetail(edited))) as FixedDetailModel;
    expect(b.yearly).toEqual({ dueMonth: 'February', reserveCents: 0, calculated: false });
    expect(b.candidate.reserveCents).toBe(0); // the owner's 0 is not "derived"
    expect(b.household).toMatchObject({ shared: null, cost: { attachedId: edited, cadence: 'yearly', dueMonth: 2 } });
  });

  test('due or paid in this period: the page says the same as the list', async () => {
    const { cost, paid } = await world();
    const due = await cost('Rijbewijs', 6000, { dueDay: 15, dueMonth: 9 });
    const done = await cost('Brandpolis', 36000, { dueDay: 3, dueMonth: 9 });
    await paid(done, '2026-09-04', 36000);
    const passed = await cost('Internet', 4000, { cadence: 'monthly', dueDay: 2 });
    expect((await read(() => useFixedDetail(due)))!.status.text).toBe('expected 15 Sep');
    expect((await read(() => useFixedDetail(done)))).toMatchObject({ status: { text: 'paid 4 Sep' }, bankSeen: true });
    expect((await read(() => useFixedDetail(passed)))!.status.text).toBe('expected 2 Sep'); // its day has passed, no debit yet: as on the list
  });
});

describe('the page of one cost', () => {
  const row = (o: Partial<CommitmentDetail> = {}): CommitmentDetail => ({
    id: 1, label: 'Vakantie', amountCents: 120000, cadence: 'yearly', dueDay: 1, dueMonth: 7, categoryKey: 'overig', categoryLabel: 'Overig', confirmed: true, detectedSeen: null, lastSeenIso: null,
    showInFixed: true, provider: null, type: null, startDate: null, endDate: null, noticeDays: null, notes: null, amountUnknown: false, ...o,
  });
  const detail = (o: Partial<CommitmentDetail>, lang: 'en' | 'nl' | 'ar' = 'en') => buildFixedDetail({ now: NOW, lang, demo: false, series: [], paidThisCycle: null, dueThisPeriod: null, commitments: [row(o)] }, 1)!;

  test('a provider stands before the cadence; without one the name is not repeated', () => {
    expect(detail({}).meta).toBe('yearly, July');
    expect(detail({ label: 'Autoverzekering', provider: 'Univé' }).meta).toBe('Univé · yearly, July');
    // In Arabic a line that begins with a Latin name is laid out right to left all the same (dotLine).
    expect(rtlParts(detail({ label: 'Autoverzekering', provider: 'Univé' }, 'ar').meta)).toEqual(['Univé', yearlyInMonth('July', 'ar')]);
    expect(detail({}, 'nl').meta).toBe('jaarlijks, juli');
    expect(detail({}, 'ar').meta).not.toMatch(/[a-z]/i);
  });

  test('a quarterly cost names the month it is due in next, whichever month of its series is stored', () => {
    expect(detail({ cadence: 'quarterly', amountCents: 9000, dueMonth: 1 })).toMatchObject({ meta: 'quarterly', yearly: { dueMonth: 'October', reserveCents: 3000, calculated: true } });
  });

  // A bill the bank could not give a month for, joined with what the owner typed or not (rulings T3-i, T5-a).
  test('without a month: only the cadence, and the month is not known', () => {
    for (const cadence of ['quarterly', 'yearly'] as const) {
      const d = detail({ cadence, dueMonth: undefined, lastSeenIso: '2026-07-31' });
      expect([d.meta, d.yearly!.dueMonth, d.candidate.month]).toEqual([cadence, null, null]);
      expect(d.bankSeen).toBe(true);
    }
  });

  test('an amount equal to its share of the year is calculated, another one is not; a monthly cost has neither', () => {
    expect(detail({ reserveCents: 10000 }).yearly).toMatchObject({ reserveCents: 10000, calculated: true });
    expect(detail({ reserveCents: 9000 }).yearly).toMatchObject({ reserveCents: 9000, calculated: false });
    const monthly = detail({ cadence: 'monthly', dueMonth: undefined });
    expect([monthly.yearly, monthly.bankSeen]).toEqual([undefined, undefined]);
  });

  test('the demo\'s Holiday is the frame; its history and "this period" are not there', () => {
    const m = buildFixedDetail({ now: DEMO_NOW, lang: 'en', demo: true, commitments: fixtureViews(fixture).commitments, series: [], paidThisCycle: null }, 15)!;
    expect(m).toMatchObject({ meta: 'yearly, July', yearly: { dueMonth: 'July', reserveCents: 10000, calculated: true }, bankSeen: false, status: { text: '' } });
  });
});

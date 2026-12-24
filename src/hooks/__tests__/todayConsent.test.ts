import { buildToday, loadToday, type TodayInput } from '../useToday';
import { fixtureViews } from './views';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertConnection, setConnectionStatus } from '@/data/repos/bankConnections';
import { seedDemo } from '@/data/demo/seed';
import { bankConnections, settings } from '@/data/schema';
import { bankStatus } from '@/services/status/sourceStatus';

const now = new Date('2026-10-05T12:00:00Z');
const bank = (validUntil: string, status: 'active' | 'error' | 'expired' = 'active') =>
  bankStatus({ id: 3, aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil, status, lastSync: '2026-10-05T09:00:00Z' }, now);
const base = (): TodayInput => ({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'en', dailyCents: [], balanceSeries: [], liabilityParts: [] });
const banners = (over: Partial<TodayInput>) => buildToday({ ...base(), ...over }).banners.map((b) => [b.tone, b.title, b.action, b.renew?.connectionId]);
const reconnect = ['Reconnect', 3];

test.each([
  ['nine days', '2026-10-14', 'ABN AMRO consent ends on 14 Oct (9 days)'],
  ['one day', '2026-10-06', 'ABN AMRO consent ends on 6 Oct (1 day)'],
  ['today', '2026-10-05T18:00:00Z', 'ABN AMRO consent ends today'],
])('consent ending in %s is a tight banner with Reconnect', (_, validUntil, title) => {
  expect(banners({ bank: bank(validUntil) })).toEqual([['tight', title, ...reconnect]]);
});

test('an ended consent says the bank is disconnected, never an end date', () => {
  expect(banners({ bank: bank('2026-12-01', 'expired') })).toEqual([['over', 'ABN AMRO is disconnected', ...reconnect]]);
});

test('a failing or healthy bank gets no banner', () => {
  expect(banners({ bank: bank('2027-01-01', 'error') })).toEqual([]);
  expect(banners({ bank: bank('2027-01-01') })).toEqual([]);
});

test('the consent banner comes first, also without a payday, and not during first setup', () => {
  const s = bank('2026-10-14');
  expect(banners({ bank: s, payday: null, cycle: null }).map((b) => b[1])).toEqual(['ABN AMRO consent ends on 14 Oct (9 days)', 'Set your payday']);
  expect(banners({ bank: s, latest: [] })).toEqual([]);
});

test('Dutch and Arabic say the same, with the name isolated in Arabic', () => {
  expect(banners({ bank: bank('2026-10-14'), lang: 'nl' })[0][1]).toBe('Toestemming voor ABN AMRO eindigt op 14 okt (9 dagen)');
  expect(banners({ bank: bank('2026-10-14'), lang: 'ar' })[0][1]).toContain('\u2068ABN AMRO\u2069');
});

test('real data: the connection is read into the banner, with or without a payday; a revoked one is not', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  await db.delete(settings);
  await db.update(bankConnections).set({ status: 'revoked' });
  const read = async () => (await loadToday(db, { now, lang: 'en', demo: false, state: null })).banners.filter((b) => b.renew).map((b) => b.title);
  expect(await read()).toEqual([]);
  const id = await insertConnection(db, { aspspName: 'ING', aspspCountry: 'NL', validUntil: '2026-10-14', sessionIdRef: 'eb.session.9' });
  expect(await read()).toEqual(['ING consent ends on 14 Oct (9 days)']);
  await setConnectionStatus(db, id, 'expired');
  expect(await read()).toEqual(['ING is disconnected']);
});

test.each([['consent-soon', 'ABN AMRO consent ends on 14 Oct (9 days)'], ['consent-expired', 'ABN AMRO is disconnected']])('demo ?state=%s is the data Today with that one banner', async (state, title) => {
  const { db } = makeTestDb();
  await seedDemo(db, state as 'consent-soon');
  const model = await loadToday(db, { now: DEMO_NOW, lang: 'en', demo: true, state });
  const data = await loadToday(db, { now: DEMO_NOW, lang: 'en', demo: true, state: null });
  expect(model.banners.map((b) => b.title)).toEqual([title]);
  expect({ ...model, banners: [] }).toEqual({ ...data, banners: [] });
});

// The perf seed has a typed payday; a detected one (auto-record) costs one more read, and the connection is read too.
test('a detected payday and a connected bank: Today still reads at most 15 statements', async () => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  await db.insert(settings).values({ key: 'payday.source', value: '"detected"', updatedAt: 'x' });
  const read = () => loadToday(db, { now: DEMO_NOW, lang: 'en', demo: false, state: null });
  await read(); // the first read stores when the first import was
  const prepare = jest.spyOn(raw, 'prepare');
  await read();
  expect(prepare.mock.calls.length).toBeLessThanOrEqual(15);
});

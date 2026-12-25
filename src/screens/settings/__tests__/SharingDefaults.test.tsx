import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { categories, shareOutbox, shareSplits } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { getShareDefaults, setShareDefault } from '@/sharing/defaults';
import { addMember, createHouseholdRow } from '@/sharing/repo';
import { Sheet } from '@/components/Sheet';
import { ShareDefault } from '@/components/sheets/ShareDefault';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { trStored } from '@/i18n';
import { SharingDefaults } from '../SharingDefaults';

// Settings → Household → Default share (Clarity C8): it fills in the split and shares nothing.
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: jest.fn() }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));

const NOW = new Date('2026-10-04T10:00:00.000Z'), ME = 'a'.repeat(32), SARA = 'b'.repeat(32);
const client = testQueryClient();
beforeEach(async () => {
  mockDb = makeTestDb().db;
  client.clear();
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  await seedTaxonomy(mockDb);
  await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: ME, now: NOW });
  for (const [id, name] of [[ME, 'Mohamed'], [SARA, 'Sara']]) await addMember(mockDb, { id, name, color: 'vers', publicKey: 'x', joinedAt: '2026-09-01T00:00:00.000Z' });
});
afterEach(() => useOverlay.getState().hideToast());
const nameOf = async (key: string) => trStored((await mockDb.select().from(categories)).find((c) => c.key === key)!.name, 'en');
async function open(node: React.ReactNode) { const r = await render(withQueryClient(withSafeArea(node), client)); await settleQueries(client); return r; }
const sheet = (categoryKey: string) => open(<Sheet onClose={() => undefined} instant><ShareDefault categoryKey={categoryKey} label="Boodschappen" /></Sheet>);

test('none: what happens now, and the category is chosen first', async () => {
  const r = await open(<SharingDefaults />);
  expect(r.getByTestId('screen-sharing-defaults-empty')).toBeTruthy();
  expect(r.getByText('No defaults yet. Every shared cost starts at 50 / 50.')).toBeTruthy();
  await fireEvent.press(r.getByText('Choose a category'));
  const s = useOverlay.getState().sheet as unknown as { id: string; props: { group: string; onSelect: (key: string | null, id?: number, label?: string) => void } };
  expect([s.id, s.props.group]).toEqual(['category-pick', 'spending']);
  await act(async () => { s.props.onSelect('boodschappen', 1, 'Boodschappen'); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-default', props: { categoryKey: 'boodschappen' } });
});

test('each category with one, yours first, and a tap opens it', async () => {
  await setShareDefault(mockDb, 'boodschappen', { mode: 'custom', percents: { [ME]: 70, [SARA]: 30 } });
  await setShareDefault(mockDb, 'wonen', { mode: 'income' });
  const r = await open(<SharingDefaults />);
  expect(r.getByTestId('screen-sharing-defaults')).toBeTruthy();
  expect(r.getByText('70 / 30')).toBeTruthy();
  expect(r.getByText('By income')).toBeTruthy();
  await fireEvent.press(r.getByText(await nameOf('wonen')));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-default', props: { categoryKey: 'wonen' } });
});

test('the sheet: a part for Sara is stored for this category, nothing is shared or sent by it, and 50 / 50 takes it away', async () => {
  const r = await sheet('boodschappen');
  expect(r.getByText('This only fills in the split. Nothing is shared by itself.')).toBeTruthy();
  await fireEvent.press(r.getByText('Custom'));
  await fireEvent.changeText(r.getByLabelText('Sara'), '30');
  expect(r.getByText('70 %')).toBeTruthy();
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect(await getShareDefaults(mockDb)).toEqual({ boodschappen: { mode: 'custom', percents: { [ME]: 70, [SARA]: 30 } } }));
  expect([await mockDb.select().from(shareSplits), await mockDb.select().from(shareOutbox)]).toEqual([[], []]);
  await r.unmount();
  client.clear();
  const again = await sheet('boodschappen');
  expect(again.getByLabelText('Sara').props.value).toBe('30');
  await fireEvent.press(again.getByText('50 / 50'));
  await fireEvent.press(again.getByText('Save'));
  await waitFor(async () => expect(await getShareDefaults(mockDb)).toEqual({}));
});

test('a part above 100 is not stored', async () => {
  const r = await sheet('boodschappen');
  await fireEvent.press(r.getByText('Custom'));
  await fireEvent.changeText(r.getByLabelText('Sara'), '130');
  await fireEvent.press(r.getByText('Save'));
  expect(await getShareDefaults(mockDb)).toEqual({});
});

test('the frames of the demo', async () => {
  useSession.setState({ demo: true });
  const r = await open(<SharingDefaults />);
  for (const text of ['Childcare', '70 / 30', 'Energy', 'By income']) expect(r.getByText(text)).toBeTruthy();
});

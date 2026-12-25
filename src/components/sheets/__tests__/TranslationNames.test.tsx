import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import { settings } from '@/data/schema';
import { log } from '@/lib/log';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import type { Db } from '@/data/db';

// Sheet/TranslationNames (kompas-ui-spec.md §5.56): who is held back from a text that goes to be translated.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const mockReset = jest.fn();
jest.mock('@/services/translate/lazy', () => ({ ...jest.requireActual('@/services/translate/lazy'), resetLazy: () => mockReset() }));
import { Sheet } from '../../Sheet';
import { TranslationNames } from '../TranslationNames';

const KEY = 'translate.names';
beforeEach(() => {
  mockDb = makeTestDb().db;
  mockReset.mockClear();
  log.clear();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'translation-names' }, dialog: null, toast: null });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

type R = Awaited<ReturnType<typeof render>>;
async function show(): Promise<R> {
  let r!: R;
  await act(async () => { r = await render(withQueryClient(withSafeArea(<Sheet onClose={() => undefined} instant><TranslationNames /></Sheet>))); });
  await waitFor(() => expect(r.getByText('Save')).toBeTruthy());
  return r;
}
const press = (r: R, label: string) => act(async () => { fireEvent.press(r.getByText(label)); });
const type = (r: R, text: string) => act(async () => { fireEvent.changeText(r.getByLabelText('First name and surname'), text); });
const saved = () => getSetting(mockDb, KEY);
const closed = () => waitFor(() => expect(useOverlay.getState().sheet).toBeNull());

test('add in both scripts, take one off, save; the texts that waited are looked at again', async () => {
  await setSetting(mockDb, KEY, ['Emre', 'Fatma']);
  const r = await show();
  await waitFor(() => expect(r.getByText('Emre')).toBeTruthy());
  await type(r, ' Noor de Wit ');
  await press(r, 'Add');
  expect(r.getByText('Noor de Wit')).toBeTruthy();
  expect(r.getByLabelText('First name and surname').props.value).toBe('');
  await type(r, 'نور دي ويت');
  await press(r, 'Add');
  await act(async () => { fireEvent.press(r.getAllByLabelText('Remove')[0]); });
  expect(r.queryByText('Emre')).toBeNull();
  expect(await saved()).toEqual(['Emre', 'Fatma']); // nothing before Save
  await press(r, 'Save');
  await closed();
  expect(await saved()).toEqual(['Fatma', 'Noor de Wit', 'نور دي ويت']);
  expect(useOverlay.getState().toast?.text).toBe('Saved');
  expect(mockReset).toHaveBeenCalled();
});

test('a name that was typed and not added goes on the list with Save; several in one go become several', async () => {
  const r = await show();
  await type(r, 'Noor de Wit, نور دي ويت، Adam de Wit');
  await press(r, 'Save');
  await closed();
  expect(await saved()).toEqual(['Noor de Wit', 'نور دي ويت', 'Adam de Wit']);
});

test('a name that is on the list already is not on it twice', async () => {
  await setSetting(mockDb, KEY, ['Noor de Wit']);
  const r = await show();
  await waitFor(() => expect(r.getByText('Noor de Wit')).toBeTruthy());
  await type(r, 'Noor de Wit');
  await press(r, 'Add');
  expect(r.getAllByText('Noor de Wit')).toHaveLength(1);
});

test('S-32: a list that cannot be read starts empty; it is repaired by names, not by an empty list', async () => {
  const damaged = '["Noor de Wit","Emr';
  await mockDb.insert(settings).values({ key: KEY, value: damaged, updatedAt: 't' });
  const r = await show();
  await press(r, 'Save');
  expect(useOverlay.getState().sheet?.id).toBe('translation-names');
  expect((await mockDb.select().from(settings)).find((s) => s.key === KEY)?.value).toBe(damaged);
  await type(r, 'Noor de Wit');
  await press(r, 'Save');
  await closed();
  expect(await saved()).toEqual(['Noor de Wit']);
});

test('a save that fails keeps the sheet and what was typed; no name in the log', async () => {
  const r = await show();
  await type(r, 'Noor de Wit');
  mockDb = new Proxy(mockDb, { get: () => { throw Object.assign(new Error('Failed query: insert\nparams: Noor de Wit'), { name: 'DrizzleQueryError' }); } }) as Db;
  await press(r, 'Save');
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe("Couldn't save. Try again."));
  expect(useOverlay.getState().sheet?.id).toBe('translation-names');
  expect(r.getByText('Noor de Wit')).toBeTruthy();
  expect(JSON.stringify(log.entries())).not.toMatch(/noor/i);
});

test('the demo shows its four names and saves nothing', async () => {
  useSession.setState({ demo: true });
  const r = await show();
  for (const n of ['Noor de Wit', 'نور دي ويت', 'Adam de Wit', 'آدم دي ويت']) expect(r.getByText(n)).toBeTruthy();
  await press(r, 'Save');
  await closed();
  expect(await mockDb.select().from(settings)).toEqual([]);
});

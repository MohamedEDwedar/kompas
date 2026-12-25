import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { eq } from 'drizzle-orm';
import type { ReactElement } from 'react';
import type { Db } from '@/data/db';
import { receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, createList, getList, listItems, setWordLink, updateList, wordLink } from '@/data/repos/shopping';
import { storeDb } from '@/test-utils/storeFixture';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';
import type { CandidateView } from '@/services/shopping/candidates';
import { Sheet } from '../../Sheet';
import { AddItem } from '../AddItem';
import { ListItem } from '../ListItem';
import { ListSettings } from '../ListSettings';
import { ListStores } from '../ListStores';
import { PickProduct } from '../PickProduct';

// Shopping list Task 16: the list page's sheets: add an item, which product, the list's settings, one item, the list's stores.
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-09-23T10:00:00Z')) };
});

const NOW = new Date('2026-09-23T10:00:00Z');
beforeEach(() => {
  mockPush.mockClear();
  mockReplace.mockClear();
  useSession.setState({ lang: 'en', demo: true, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, toast: null });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

const settle = (ms = 40) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });
async function mount(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const r = await render(<QueryClientProvider client={client}>{withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{ui}</Sheet>)}</QueryClientProvider>);
  await settle();
  return r;
}
const toastText = () => useOverlay.getState().toast?.text;

describe('every sheet renders in three languages (the demo frames)', () => {
  type Words = Record<Lang, string[]>;
  const CASES: [string, () => ReactElement, Words][] = [
    ['AddItem', () => <AddItem />, { en: ['Add an item', 'From what you bought before', 'Halfvolle melk 2 L', 'None of these: keep my words', 'Quantity', 'Always on this list'], nl: ['Product toevoegen', 'Uit wat je eerder kocht', 'Geen van deze: houd mijn woorden', 'Aantal'], ar: ['أضف منتجاً', 'مما اشتريته سابقًا', 'الكمية'] }],
    ['PickProduct', () => <PickProduct />, { en: ['Which product is this?', 'Kompas is not sure what "pasta" means for you.', 'Penne 500 g', 'Kompas remembers your choice for this word.'], nl: ['Welk product is dit?', 'Kompas weet niet zeker wat "pasta" voor jou betekent.'], ar: ['أي منتج هذا؟'] }],
    ['ListSettings', () => <ListSettings />, { en: ['List settings', 'Repeats', 'Shopping day', 'Saturday 19 Sep', 'AH, Lidl, Jumbo', 'Yoghurt naturel 1 L', 'Delete list'], nl: ['Lijstinstellingen', 'Herhaalt', 'Boodschappendag', 'zaterdag 19 sep'], ar: ['إعدادات القائمة', 'يوم التسوق'] }],
    ['ListItem', () => <ListItem />, { en: ['Halfvolle melk 2 L', 'last bought 9 Sep · AH', 'Quantity', 'Remove item', 'Private'], nl: ['laatst gekocht 9 sep · AH', 'Aantal'], ar: ['الكمية'] }],
    ['ListStores', () => <ListStores />, { en: ['Shops for this list', 'Albert Heijn', 'usual', 'shop app signed in · offers included', 'Lidl Plus offers · prices from your own receipts', 'from your receipts only'], nl: ['Winkels voor deze lijst', 'vast', 'winkel-app ingelogd · aanbiedingen inbegrepen', 'Lidl Plus-aanbiedingen · prijzen van je eigen bonnen', 'alleen van je bonnen'], ar: ['متاجر هذه القائمة', 'معتاد', 'عروض Lidl Plus · الأسعار من إيصالاتك', 'من إيصالاتك فقط'] }],
  ];
  for (const [name, ui, words] of CASES) {
    test(name, async () => {
      for (const lang of ['en', 'nl', 'ar'] as Lang[]) {
        useSession.setState({ lang });
        const r = await mount(ui());
        for (const s of words[lang]) expect(r.getAllByText(s).length).toBeGreaterThan(0);
        await r.unmount();
      }
    });
  }
});

async function fixture() {
  const s = await storeDb();
  mockDb = s.db;
  const [sub] = await s.db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const melk = await upsertProduct(s.db, 'Halfvolle melk', sub.id, 'l');
  const penne = await upsertProduct(s.db, 'Pasta penne', sub.id, 'pc');
  const spaghetti = await upsertProduct(s.db, 'Pasta spaghetti', sub.id, 'pc');
  const line = async (product: number, day: string) => {
    const r = await insertReceipt(s.db, { source: 'ah', store: null, totalCents: 119, imagePath: null, rawJson: '{}', merchant: 'Albert Heijn', purchasedAt: `${day}T10:00:00Z` }, [{ name: 'x', qty: 1, unitPriceCents: 119, lineTotalCents: 119, discountCents: 0 }]);
    await s.db.update(receiptItems).set({ productId: product }).where(eq(receiptItems.id, r.itemIds[0]));
  };
  await line(melk, '2026-09-15');
  await line(penne, '2026-09-10');
  await line(spaghetti, '2026-09-11');
  const list = await createList(s.db, { name: 'Weekboodschappen', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: ['ah', 'lidl'] }, NOW);
  useSession.setState({ demo: false, state: null });
  return { ...s, list, melk, penne, spaghetti };
}
const fieldOf = (r: Awaited<ReturnType<typeof mount>>) => r.getByLabelText('Add an item', { exact: true, hidden: true });

describe('Sheet/AddItem on real data', () => {
  test('typing shows the products bought before; a row adds that product and remembers the words', async () => {
    const f = await fixture();
    const r = await mount(<AddItem listId={f.list} />);
    await act(async () => { fireEvent.changeText(fieldOf(r), 'melk'); });
    await settle(400);
    await waitFor(() => expect(r.getByTestId(`candidate-${f.melk}`)).toBeTruthy());
    expect(r.getByText('Halfvolle melk')).toBeTruthy();
    expect(r.getByText('15 Sep')).toBeTruthy();
    await act(async () => { fireEvent.press(r.getByTestId(`candidate-${f.melk}`)); });
    await settle();
    expect((await listItems(f.db, f.list))[0]).toMatchObject({ productId: f.melk, text: 'Halfvolle melk', unit: 'l', origin: 'typed' });
    expect(await wordLink(f.db, 'melk')).toMatchObject({ productId: f.melk, source: 'manual' });
    expect(useOverlay.getState().sheet).toBeNull();
    expect(toastText()).toBe('Added to the list');
  });

  test('Add with a remembered word links the item with its quantity and always', async () => {
    const f = await fixture();
    await setWordLink(f.db, 'melk', f.melk, 'manual', null);
    const r = await mount(<AddItem listId={f.list} />);
    await act(async () => { fireEvent.changeText(fieldOf(r), 'melk'); });
    await act(async () => { fireEvent.press(r.getByLabelText('More')); });
    await act(async () => { fireEvent.press(r.getByRole('switch')); });
    await act(async () => { fireEvent.press(r.getByText('Add')); });
    await settle();
    expect((await listItems(f.db, f.list))[0]).toMatchObject({ productId: f.melk, qty: 2, always: 1 });
  });

  test('an unsure word is added as typed and opens the product question; "keep my words" adds the text as it is', async () => {
    const f = await fixture();
    const r = await mount(<AddItem listId={f.list} />);
    await act(async () => { fireEvent.changeText(fieldOf(r), 'pasta'); });
    await act(async () => { fireEvent.press(r.getByText('Add')); });
    await settle();
    const [item] = await listItems(f.db, f.list);
    expect(item).toMatchObject({ text: 'pasta', productId: null });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'pick-product', props: { listId: f.list, itemId: item.id, typed: 'pasta' } });
    await r.unmount();

    useOverlay.setState({ sheet: null });
    const r2 = await mount(<AddItem listId={f.list} />);
    await act(async () => { fireEvent.changeText(fieldOf(r2), 'zeepdispenser'); });
    await settle(400);
    await act(async () => { fireEvent.press(r2.getByTestId('keep-words')); });
    await settle();
    expect((await listItems(f.db, f.list)).map((i) => i.text)).toEqual(['pasta', 'zeepdispenser']);
  });

  test('S5: a double tap inserts once', async () => {
    const f = await fixture();
    const r = await mount(<AddItem listId={f.list} />);
    await act(async () => { fireEvent.changeText(fieldOf(r), 'pasta'); });
    await act(async () => { fireEvent.press(r.getByText('Add')); fireEvent.press(r.getByText('Add')); });
    await settle();
    expect(await listItems(f.db, f.list)).toHaveLength(1);
  });

  test('U2: the keyboard Done submits', async () => {
    const f = await fixture();
    const r = await mount(<AddItem listId={f.list} />);
    await act(async () => { fireEvent.changeText(fieldOf(r), 'pasta'); });
    await act(async () => { fireEvent(fieldOf(r), 'submitEditing'); });
    await settle();
    expect((await listItems(f.db, f.list)).map((i) => i.text)).toEqual(['pasta']);
  });

  test('C10: kg to pc rounds the quantity to a whole number, at least 1', async () => {
    const f = await fixture();
    const r = await mount(<AddItem listId={f.list} />);
    await act(async () => { fireEvent.changeText(fieldOf(r), 'pasta'); });
    await act(async () => { fireEvent.press(r.getByText('kg')); });
    await act(async () => { fireEvent.press(r.getByLabelText('Fewer')); });
    await act(async () => { fireEvent.press(r.getByText('pc')); });
    await act(async () => { fireEvent.press(r.getByText('Add')); });
    await settle();
    expect((await listItems(f.db, f.list))[0]).toMatchObject({ unit: 'pc', qty: 1 });
  });

  test('Add stays off until something is typed', async () => {
    const f = await fixture();
    const r = await mount(<AddItem listId={f.list} />);
    await act(async () => { fireEvent.press(r.getByText('Add')); });
    await settle();
    expect(await listItems(f.db, f.list)).toEqual([]);
  });
});

describe('Sheet/PickProduct', () => {
  async function asked() {
    const f = await fixture();
    const r0 = await mount(<AddItem listId={f.list} />);
    await act(async () => { fireEvent.changeText(fieldOf(r0), 'pasta'); });
    await act(async () => { fireEvent.press(r0.getByText('Add')); });
    await settle();
    await r0.unmount();
    const props = useOverlay.getState().sheet!.props as { listId: number; itemId: number; typed: string; options: CandidateView[] };
    useOverlay.setState({ sheet: null });
    return { f, props };
  }

  test('the top candidates and "keep my words"; Choose remembers the pick as a manual link and links the item', async () => {
    const { f, props } = await asked();
    const r = await mount(<PickProduct {...props} />);
    expect(r.getByText('Which product is this?')).toBeTruthy();
    expect(r.getByText('Kompas is not sure what "pasta" means for you.')).toBeTruthy();
    expect(props.options.map((o) => o.productId).sort()).toEqual([f.penne, f.spaghetti].sort());
    expect(r.getByTestId('pick-keep')).toBeTruthy();
    await act(async () => { fireEvent.press(r.getByTestId(`pick-${f.spaghetti}`)); });
    await act(async () => { fireEvent.press(r.getByText('Choose')); });
    await settle();
    expect((await listItems(f.db, f.list))[0]).toMatchObject({ text: 'pasta', productId: f.spaghetti });
    expect(await wordLink(f.db, 'pasta')).toMatchObject({ productId: f.spaghetti, source: 'manual' });
  });

  test('"keep my words" leaves the item as typed and remembers nothing', async () => {
    const { f, props } = await asked();
    const r = await mount(<PickProduct {...props} />);
    await act(async () => { fireEvent.press(r.getByTestId('pick-keep')); });
    await act(async () => { fireEvent.press(r.getByText('Choose')); });
    await settle();
    expect((await listItems(f.db, f.list))[0]).toMatchObject({ text: 'pasta', productId: null });
    expect(await wordLink(f.db, 'pasta')).toBeNull();
  });
});

describe('Sheet/ListItem on real data', () => {
  test('Save writes the quantity, unit and always; Remove item takes it off the list', async () => {
    const f = await fixture();
    const id = await addItem(f.db, { listId: f.list, text: 'melk', productId: f.melk, origin: 'typed' }, NOW);
    const r = await mount(<ListItem listId={f.list} itemId={id} />);
    expect(r.getByText('last bought 15 Sep · AH')).toBeTruthy();
    expect(r.queryByText('Private')).toBeNull(); // the household switch is the sharing task's
    await act(async () => { fireEvent.press(r.getByLabelText('More')); });
    await act(async () => { fireEvent.press(r.getByText('kg')); });
    await act(async () => { fireEvent.press(r.getByRole('switch')); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    await settle();
    expect((await listItems(f.db, f.list))[0]).toMatchObject({ qty: 2, unit: 'kg', always: 1 });
    expect(toastText()).toBe('Saved');
    await r.unmount();
    const r2 = await mount(<ListItem listId={f.list} itemId={id} />);
    await act(async () => { fireEvent.press(r2.getByText('Remove item')); });
    await settle();
    expect(await listItems(f.db, f.list)).toEqual([]);
    expect(toastText()).toBe('Item removed');
  });
});

describe('Sheet/ListSettings on real data', () => {
  test('Save writes the name, rhythm and shopping day; always items come off with their X', async () => {
    const f = await fixture();
    const a = await addItem(f.db, { listId: f.list, text: 'Halfvolle melk', productId: f.melk, origin: 'typed', always: true }, NOW);
    const r = await mount(<ListSettings listId={f.list} />);
    expect(r.getByDisplayValue('Weekboodschappen')).toBeTruthy();
    expect(r.getByText('Halfvolle melk')).toBeTruthy();
    expect(r.getByText('AH, Lidl')).toBeTruthy();
    await act(async () => { fireEvent.changeText(r.getByDisplayValue('Weekboodschappen'), 'Voorraad'); });
    await act(async () => { fireEvent.press(r.getByText('Month')); });
    await act(async () => { fireEvent.press(r.getByText('Shopping day')); }); // steps to the first day of the period
    await act(async () => { fireEvent.press(r.getByLabelText('Remove')); });
    await settle();
    expect((await listItems(f.db, f.list)).find((i) => i.id === a)).toMatchObject({ always: 0 });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    await settle();
    expect(await getList(f.db, f.list)).toMatchObject({ name: 'Voorraad', rhythm: 'month', shoppingDay: '2026-09-21' });
    expect(toastText()).toBe('Saved');
  });

  test('a store that is no chain shows the name its rule gives it (as the Shops screen does); one with no rule, its key title-cased', async () => {
    const f = await fixture();
    await f.rule('name:oost-west supermarkt b', 'Oost en West', 'boodschappen');
    await updateList(f.db, f.list, { stores: ['ah', 'name:oost-west supermarkt b', 'name:andere winkel'] }, NOW);
    const r = await mount(<ListSettings listId={f.list} />);
    expect(r.getByText('AH, Oost en West, Andere Winkel')).toBeTruthy();
  });

  test('Stores saves what changed first, then opens the stores sheet', async () => {
    const f = await fixture();
    const r = await mount(<ListSettings listId={f.list} />);
    await act(async () => { fireEvent.changeText(r.getByDisplayValue('Weekboodschappen'), 'Eerst'); });
    await act(async () => { fireEvent.press(r.getByText('Shops')); });
    await settle();
    expect((await getList(f.db, f.list))!.name).toBe('Eerst');
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'list-stores', props: { listId: f.list } });
  });

  test('Delete list asks first: nothing is deleted until the dialog is confirmed; then the list goes and the overview opens', async () => {
    const f = await fixture();
    await addItem(f.db, { listId: f.list, text: 'melk', productId: null, origin: 'typed' }, NOW);
    const r = await mount(<ListSettings listId={f.list} />);
    await act(async () => { fireEvent.press(r.getByText('Delete list')); });
    await settle();
    const dialog = useOverlay.getState().dialog!;
    expect(dialog.id).toBe('list-delete');
    expect(dialog.props!.title).toBe('Delete this list?');
    const actions = dialog.props!.actions as { label: string; variant: string; autofocus?: boolean; onPress: () => void }[];
    expect(actions.map((x) => [x.label, x.variant, !!x.autofocus])).toEqual([['Cancel', 'secondary', true], ['Delete', 'danger', false]]);
    expect(await getList(f.db, f.list)).not.toBeNull(); // asking deletes nothing
    await act(async () => { actions[0].onPress(); });
    await settle();
    expect(useOverlay.getState().dialog).toBeNull();
    expect(await getList(f.db, f.list)).not.toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
    await act(async () => { actions[1].onPress(); });
    await settle();
    expect(await getList(f.db, f.list)).toBeNull();
    expect(await listItems(f.db, f.list)).toEqual([]);
    expect(mockReplace).toHaveBeenCalledWith('/shopping');
    expect(toastText()).toBe('List deleted');
  });
});

describe('Sheet/ListStores on real data', () => {
  test('the owner\'s grocers with the biggest spender as usual; the list\'s stores are on; a switch saves at once', async () => {
    const f = await fixture();
    for (const [key, name] of [['name:ALBERT HEIJN', 'Albert Heijn'], ['name:LIDL', 'Lidl'], ['name:JUMBO', 'Jumbo']] as const) await f.rule(key, name, 'boodschappen');
    await f.bank('name:ALBERT HEIJN', '2026-09-12', -6742);
    await f.bank('name:LIDL', '2026-09-11', -4000);
    await f.bank('name:JUMBO', '2026-09-10', -3000);
    const r = await mount(<ListStores listId={f.list} />);
    await waitFor(() => expect(r.getByText('Jumbo')).toBeTruthy());
    expect(r.getAllByText('usual').length).toBe(1);
    expect(within(r.getByTestId('store-ah')).getByText('usual')).toBeTruthy();
    const on = (key: string) => within(r.getByTestId(`store-${key}`)).getByRole('switch');
    expect(on('ah').props.accessibilityState.checked).toBe(true);
    expect(on('jumbo').props.accessibilityState.checked).toBe(false);
    await act(async () => { fireEvent.press(on('jumbo')); });
    await act(async () => { fireEvent.press(on('lidl')); });
    await settle();
    expect((await getList(f.db, f.list))!.storeKeys).toEqual(['ah', 'jumbo']);
  });
});

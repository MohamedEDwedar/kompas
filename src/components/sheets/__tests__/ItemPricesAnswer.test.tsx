import { PixelRatio, StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { addItem, createList, OWNER_VERDICT, readListChecks, saveQuotes, saveVerdicts, updateItem, verdictsFor } from '@/data/repos/shopping';
import { priceVerdicts } from '@/data/schema';
import { refreshListBest } from '@/services/shopping/listBest';
import { EQUIVALENCE_VERSION } from '@/services/shopping/shoppingQuestions';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { Sheet } from '../../Sheet';
import { ItemPrices } from '../ItemPrices';

// Clarity C11 step 8 (S-52), on real data: the owner's two answers about a product that is perhaps the one on the list.
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async () => null) }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), getClock: () => () => new Date('2026-09-23T10:00:00Z'), useClock: () => new Date('2026-09-23T10:00:00Z') }));

const NOW = new Date('2026-09-23T10:00:00Z'), PIECE = { sizeNorm: 1, unit: 'pc' as const }, LITRE = { sizeNorm: 1, unit: 'l' as const };
beforeEach(() => {
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, toast: null });
});

type Row = readonly [store: string, title: string, cents: number, size?: { sizeNorm: number | null; unit: 'l' | null }];
const MILK: readonly Row[] = [['ah', 'melk', 129], ['lidl', 'pak', 99], ['lidl', 'fles', 109], ['lidl', 'kan', 119], ['lidl', 'vat', 899], ['lidl', 'tank', 999]];
/** Milk at Albert Heijn; at Lidl one the classifier doubts, and four nobody judged. `right`: the titles that were judged to be the product, of a litre. */
async function sheet(rows = MILK, right: string[] = []) {
  const { db } = makeTestDb();
  mockDb = db;
  const list = await createList(db, { name: 'L', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: ['ah', 'lidl'] }, NOW);
  const item = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
  const at = NOW.toISOString(), judged = { wantedNorm: 'melk', ...PIECE, promptVersion: EQUIVALENCE_VERSION, judgedAt: at };
  await saveVerdicts(db, [{ ...judged, store: 'ah', titleNorm: 'melk', verdict: 'use', yes: 0.95 }, { ...judged, store: 'lidl', titleNorm: 'pak', verdict: 'alternative', yes: 0.7 },
    ...right.map((titleNorm) => ({ ...judged, ...LITRE, store: 'ah', titleNorm, verdict: 'use' as const, yes: 0.95 }))]);
  await saveQuotes(db, rows.map(([storeKey, title, priceCents, size]) => ({
    queryNorm: 'melk', storeKey, sourceId: storeKey, kind: 'app' as const, title, ...(size ?? PIECE), priceCents, unitPriceCents: null, offerJson: null, url: null, fetchedAt: at, cachedAt: at,
  })));
  await refreshListBest(db, list, NOW);
  const client = testQueryClient();
  const r = await render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant><ItemPrices listId={list} itemId={item} /></Sheet>), client));
  await settleQueries(client);
  const tap = async (words: string, nth = 0) => { await act(async () => { fireEvent.press(r.getAllByText(words)[nth]); }); await settleQueries(client); };
  const kept = async (title: string) => { const v = (await verdictsFor(db, ['melk'])).find((x) => x.titleNorm === title); return v ? [v.verdict, v.promptVersion === OWNER_VERDICT] : null; };
  return { db, list, r, tap, kept };
}

test('three products of a shop at a time, the doubted one first; an answer brings the next and is kept for good', async () => {
  const { r, tap, kept } = await sheet();
  const on = () => ['pak', 'fles', 'kan', 'vat', 'tank'].filter((t) => r.queryByText(t) || r.queryByText(new RegExp(`^${t} · (?!your answer)`)));
  expect(r.getAllByText('This is it')).toHaveLength(3);
  expect(on()).toEqual(['pak', 'fles', 'kan', 'vat', 'tank']); // the last two among the other products found
  expect(r.getByText('no price')).toBeTruthy();
  expect(r.queryByText(/Cheapest found/)).toBeNull();
  await tap('Not this');
  expect(await kept('pak')).toEqual(['drop', true]);
  expect([on(), r.getAllByText('This is it').length]).toEqual([['fles', 'kan', 'vat', 'tank'], 3]);
  expect(r.getByText('pak · your answer: not this')).toBeTruthy();
  await tap('This is it'); // fles, 1,09: what is dearer than that is asked no more
  expect(await kept('fles')).toEqual(['use', true]);
  expect(r.queryByText('Is this it?')).toBeNull();
  expect(r.getByText('Cheapest found: Lidl')).toBeTruthy();
  expect(useOverlay.getState().toast?.text).toBe('Counted from now on');
});

test('Undo takes back the last answer only; what the check came to follows each time', async () => {
  const { db, list, r, tap, kept } = await sheet();
  const best = async () => (await readListChecks(db, [list])).get(list)!.best?.store ?? null;
  expect(await best()).toBeNull();
  await tap('This is it');
  expect([await kept('pak'), await best()]).toEqual([['use', true], 'lidl']);
  await act(async () => { useOverlay.getState().toast!.action!.onPress(); });
  await act(async () => { await new Promise((done) => setTimeout(done, 40)); });
  expect([await kept('pak'), await best(), r.getAllByText('This is it').length]).toEqual([['alternative', false], null, 3]);
});

test('an answer that cannot be kept says so and changes nothing', async () => {
  const { db, r, tap } = await sheet();
  const full = jest.spyOn(db, 'insert').mockImplementation(() => { throw new Error('disk'); });
  await tap('This is it');
  expect(useOverlay.getState().toast?.text).toBe("Couldn't save. Try again.");
  expect(r.getAllByText('This is it')).toHaveLength(3);
  full.mockRestore();
  expect((await db.select().from(priceVerdicts)).some((v) => v.promptVersion === OWNER_VERDICT)).toBe(false);
});

test('a wrong tap can be put right later: "Change" makes it a question again, for this sheet and for what the check came to (S-63)', async () => {
  const { db, list, r, tap, kept } = await sheet();
  const best = async () => (await readListChecks(db, [list])).get(list)!.best?.store ?? null;
  await tap('This is it');
  expect([await best(), r.queryAllByText('Is this it?').length]).toEqual(['lidl', 0]);
  useOverlay.setState({ toast: null }); // long after its Undo is gone
  await tap('Change');
  expect([await kept('pak'), await best(), r.queryAllByText(/· your answer/).length, r.getAllByText('This is it').length]).toEqual([null, null, 0, 3]);
  await tap('Not this');
  expect(await kept('pak')).toEqual(['drop', true]);
});

test('a product whose size nobody can read is only asked "Not this" where the shop has one with a size, and says why it does not count (S-62)', async () => {
  const { r, tap, kept } = await sheet([['ah', 'melk', 129, LITRE], ['ah', 'duur', 199, LITRE], ['ah', 'zak', 99, { sizeNorm: null, unit: null }]], ['melk', 'duur']);
  for (const s of ['Is this it?', 'zak · not counted: size unknown', 'Not this', 'duur']) expect(r.getAllByText(s)).toHaveLength(1);
  for (const s of ['This is it', /until you say so/, /other product$/]) expect(r.queryByText(s)).toBeNull(); // "duur" is the product, and only costs more (review, Minor 5)
  await tap('Not this');
  expect(await kept('zak')).toEqual(['drop', true]);
  expect(r.getByText('zak · your answer: not this')).toBeTruthy();
});

test('at large text the two answers stand under each other, each in a button as wide as the sheet (review, Minor 6)', async () => {
  const direction = async () => { const { r } = await sheet(); const d = StyleSheet.flatten(r.getAllByTestId('answer-row')[0].props.style).flexDirection; await r.unmount(); return d; };
  const spy = jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1);
  try {
    expect(await direction()).toBe('row');
    spy.mockReturnValue(2);
    expect(await direction()).toBe('column');
  } finally { spy.mockRestore(); }
});

test('a product the owner said yes to says why it does not count once its shop has a pack with a size', async () => {
  const none = { sizeNorm: null, unit: null };
  const { r, tap } = await sheet([['ah', 'melk', 129, LITRE], ['lidl', 'pak', 99, none]], ['melk']);
  await tap('This is it');
  expect(r.getByText('pak · your answer: this is it')).toBeTruthy(); // it is Lidl's price
  await saveQuotes(mockDb, [{ queryNorm: 'melk', storeKey: 'lidl', sourceId: 'lidl', kind: 'app', title: 'fles', ...LITRE, priceCents: 109, unitPriceCents: null, offerJson: null, url: null, fetchedAt: NOW.toISOString(), cachedAt: NOW.toISOString() }]);
  await saveVerdicts(mockDb, [{ wantedNorm: 'melk', ...LITRE, store: 'lidl', titleNorm: 'fles', verdict: 'use', yes: 0.95, promptVersion: EQUIVALENCE_VERSION, judgedAt: NOW.toISOString() }]);
  await r.unmount();
  const client = testQueryClient();
  const later = await render(withQueryClient(withSafeArea(<Sheet onClose={() => undefined} instant><ItemPrices listId={1} itemId={1} /></Sheet>), client));
  await settleQueries(client);
  expect(later.getByText('pak · your answer: this is it · not counted: size unknown')).toBeTruthy();
});

test('for an item in litres every size is compared, so a right pack that only costs more is not "another size"', async () => {
  const { db, r } = await sheet([['ah', 'melk', 129, LITRE], ['ah', 'groot', 399, { sizeNorm: 2, unit: 'l' }]], ['melk']);
  await saveVerdicts(db, [{ wantedNorm: 'melk', sizeNorm: 2, unit: 'l', store: 'ah', titleNorm: 'groot', verdict: 'use', yes: 0.95, promptVersion: EQUIVALENCE_VERSION, judgedAt: NOW.toISOString() }]);
  await r.unmount();
  const shown = async (unit: 'l' | null) => {
    await updateItem(db, 1, { unit }, NOW);
    const client = testQueryClient();
    const s = await render(withQueryClient(withSafeArea(<Sheet onClose={() => undefined} instant><ItemPrices listId={1} itemId={1} /></Sheet>), client));
    await settleQueries(client);
    const seen = [s.queryAllByText('groot').length, s.queryAllByText('groot · not counted: other size').length];
    await s.unmount();
    return seen;
  };
  expect([await shown('l'), await shown(null)]).toEqual([[1, 0], [0, 1]]);
});

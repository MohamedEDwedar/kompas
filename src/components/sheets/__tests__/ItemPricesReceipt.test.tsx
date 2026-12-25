import { act, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import type { Db } from '@/data/db';
import { receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, createList, saveQuotes } from '@/data/repos/shopping';
import { refreshListBest } from '@/services/shopping/listBest';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';
import { Sheet } from '../../Sheet';
import { ItemPrices } from '../ItemPrices';

// Clarity C11 step 3: the price sheet says plainly which price is one the owner paid, and when. Its demo frames come later.
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), getClock: () => () => new Date('2026-09-23T10:00:00Z'), useClock: () => new Date('2026-09-23T10:00:00Z') }));

const NOW = new Date('2026-09-23T10:00:00Z');
beforeEach(() => {
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, toast: null });
});

test('a price from a receipt names the receipts and its day; one that is not counted for want of a size says that', async () => {
  const { db } = makeTestDb();
  mockDb = db;
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const melk = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
  const r = await insertReceipt(db, { source: 'photo', store: null, totalCents: 99, imagePath: null, rawJson: '{}', merchant: 'Lidl', purchasedAt: '2026-09-03' }, [{ name: 'HUISMERK MELK', qty: 1, unitPriceCents: 99, lineTotalCents: 99, discountCents: 0 }]);
  await db.update(receiptItems).set({ productId: melk, quantityNorm: 1, unitNorm: 'l' }).where(eq(receiptItems.id, r.itemIds[0])); // a litre is the usual size
  const listId = await createList(db, { name: 'L', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: ['ah', 'lidl', 'aldi'] }, NOW);
  const itemId = await addItem(db, { listId, text: 'melk', productId: melk, origin: 'typed' }, NOW);
  const row = (storeKey: string, kind: 'app' | 'receipt', title: string, sizeNorm: number | null, priceCents: number, fetchedAt: string) => ({ queryNorm: 'halfvolle melk', storeKey, sourceId: kind === 'app' ? storeKey : 'receipts', kind, title, sizeNorm, unit: sizeNorm ? ('l' as const) : null, priceCents, unitPriceCents: null, offerJson: null, url: null, fetchedAt, cachedAt: NOW.toISOString() });
  await saveQuotes(db, [row('ah', 'app', 'Halfvolle melk', 1, 129, NOW.toISOString()), row('lidl', 'receipt', 'HUISMERK MELK', 1, 99, '2026-09-03'), row('aldi', 'receipt', 'HV MELK', null, 89, '2026-09-10')]);
  await refreshListBest(db, listId, NOW);

  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const s = await render(<QueryClientProvider client={client}>{withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant><ItemPrices listId={listId} itemId={itemId} /></Sheet>)}</QueryClientProvider>);
  await act(async () => { await new Promise((done) => setTimeout(done, 100)); });
  for (const text of ['Cheapest found: Lidl', 'HUISMERK MELK · 1 l · from your receipts 3 Sep', 'Halfvolle melk · 1 l · app today', 'Other products found', 'HV MELK · not counted: size unknown']) expect(s.getByText(text)).toBeTruthy();
  expect(s.getAllByLabelText('Your receipts')).toHaveLength(2); // Lidl's price, and Aldi's line that is not counted
  expect(s.getAllByLabelText('Shop app')).toHaveLength(1);
  expect(s.queryByLabelText('Price file')).toBeNull();
});

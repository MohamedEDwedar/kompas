import { demoStore } from '@/data/demo/stores';
import { storeDetailView } from '../useStoreDetail';

const view = (topItems: any[], lang: 'nl' | 'en') => {
  const s = demoStore('albert heijn')!;
  return storeDetailView({ ...s, detail: { ...s.detail, topItems }, orderRow: new Map() }, '2026-09-20', lang).items;
};
test('a productless top item keeps its dictionary translation (Dutch)', () => {
  expect(view([{ name: 'Semi-skimmed milk 1,5L', count: 2, cents: 400 }], 'nl')[0].name).toBe('Halfvolle melk 1,5L');
});
test('a top item with a product shows the product name in the language', () => {
  expect(view([{ name: 'Vijgen vers', canonicalName: 'vijg', nameEn: 'Fresh figs', nameAr: 'x', count: 1, cents: 100 }], 'en')[0].name).toBe('Fresh figs');
});

import { demoStore } from '@/data/demo/stores';
import { demoDetailView, storeDetailView } from '../useStoreDetail';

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
test('the demo\'s Often bought follows the picked period (A5)', () => {
  const now = new Date('2026-09-13T10:00:00Z');
  expect(demoDetailView('albert heijn', now, 'en', 'all')!.items).toHaveLength(5);
  expect(demoDetailView('albert heijn', now, 'en', 'month:2026-08')!.items).toHaveLength(5);
  expect(demoDetailView('albert heijn', now, 'en', 'month:2026-06')!.items).toEqual([]);
});

// Auto-record decision 5: a store's receipt rows say where each receipt came from.
test('a store receipt row names its source: a shop app receipt, a scan', () => {
  const s = demoStore('albert heijn')!;
  const v = storeDetailView({ ...s, orderRow: new Map() }, '2026-09-20', 'en');
  const chips = v.months.flatMap((m) => m.rows.flatMap((r) => r.chips));
  expect(chips).toContain('Shop · ⁨Albert Heijn⁩');
  expect(chips).toContain('Scan');
  expect(chips).not.toContain('App');
  expect(chips).not.toContain('Photo');
});

test('a mail receipt row reads Email · sender and a store receipt Shop · shop, from the receipts behind the row', () => {
  const s = demoStore('albert heijn')!;
  const base = s.detail.purchases[0];
  const rows = [
    { ...base, id: 'x1', date: '2026-09-10', sources: ['mail' as const], receipts: [{ source: 'mail', merchant: 'bol.com', manual: false }] },
    { ...base, id: 'x2', date: '2026-09-09', sources: ['bank' as const, 'app' as const], receipts: [{ source: 'lidl', merchant: 'Lidl', manual: false }] },
  ];
  const v = storeDetailView({ ...s, detail: { ...s.detail, purchases: rows }, orderRow: new Map() }, '2026-09-20', 'en');
  const chips = Object.fromEntries(v.months.flatMap((m) => m.rows.map((r) => [r.id, r.chips])));
  expect(chips.x1).toEqual(['Email · ⁨bol.com⁩']);
  expect(chips.x2).toContain('Shop · ⁨Lidl⁩');
});

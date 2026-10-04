// The §6 promise: a store is one adapter plus one config entry. A fake adapter registered only here syncs and shows.
test('a fourth store syncs and appears in Settings → Receipts with no other edit', async () => {
  const descriptor = { id: 'teststore', name: 'Test Store', shortName: 'Test', kind: 'store', auth: 'webview_oauth', merchantAliases: [] };
  const source = {
    id: 'teststore', displayName: 'Test Store', auth: 'webview_oauth', merchantAliases: [], login: jest.fn(), logout: jest.fn(),
    health: async () => ({ loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }),
    listReceipts: async () => [{ externalId: 'x1', purchasedAt: '2026-10-01', totalCents: 250 }],
    getReceipt: async () => ({ merchant: 'Test Store', store: null, purchased_at: '2026-10-01', currency: 'EUR', total_cents: 250, confidence: 1,
      items: [{ name: 'Brood', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 250, discount_cents: 0 }] }),
  };
  jest.doMock('../providers/lidl', () => ({ source })); // the registry's adapter list, one slot swapped for the fake
  jest.doMock('../providers/lidl/descriptor', () => ({ descriptor })); // and its descriptor (pure data, read by descriptors.ts)
  jest.doMock('../../../../config/receipts.json', () => ({ sources: [{ id: 'photo' }, { id: 'teststore' }, { id: 'ah' }, { id: 'jumbo' }, { id: 'mail' }] }));
  await jest.isolateModulesAsync(async () => {
    const { syncReceipts } = require('@/services/sync/syncReceipts');
    const { makeTestDb } = require('@/data/__tests__/testDb');
    const { db } = makeTestDb();
    const out = await syncReceipts(db, { force: true, now: new Date('2026-10-03T10:00:00Z') });
    expect(out.teststore).toEqual({ inserted: 1, skipped: 0 });
    const { realReceiptSourcesModel } = require('@/hooks/settings/receiptSources');
    const snap = { photoReceipts: 0, receiptSources: { teststore: { status: 'ok', lastSync: '2026-10-03T09:00:00Z', receipts: 1 }, mail: { connected: false, orders: 0 } } };
    const rows = realReceiptSourcesModel(snap, 'en', new Date('2026-10-03T10:00:00Z'));
    expect(rows.map((r: { name: string }) => r.name)).toContain('Test Store');
    expect(rows.find((r: { name: string }) => r.name === 'Test Store')).toMatchObject({ source: 'teststore', action: { kind: 'logout' } });
  });
});

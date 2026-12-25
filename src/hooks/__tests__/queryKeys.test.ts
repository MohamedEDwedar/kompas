import fs from 'node:fs';
import path from 'node:path';
import { invalidate, invalidateForSync, QUERY_READS, qk, rootsReading, syncAreas, WRITE_AREAS } from '../queryKeys';
import { noChanges } from '@/services/sync/SyncOrchestrator';

// Performance A: one registry of query keys; writes refresh what they changed, not every cached query.
const SRC = path.resolve(__dirname, '../..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return e.name === '__tests__' ? [] : files(p);
  return /\.tsx?$/.test(e.name) ? [p] : [];
});
const sources = [...files(SRC), ...files(path.resolve(SRC, '../app'))].map((f) => ({ f, s: fs.readFileSync(f, 'utf8') }));

test('every query key starts with a registered root (qk.*), never a string literal', () => {
  const literal = sources.filter(({ s }) => /queryKey:\s*\[\s*['"`]/.test(s) || /QUERY_KEY\s*=\s*\[\s*['"`]/.test(s)).map(({ f }) => path.relative(SRC, f));
  expect(literal).toEqual([]);
  const used = new Set(sources.flatMap(({ s }) => [...s.matchAll(/\[qk\.(\w+)/g)].map((m) => m[1])));
  for (const root of used) expect(Object.keys(QUERY_READS)).toContain(root);
});

test('no write refreshes every query: the bare invalidateQueries() is gone outside the registry', () => {
  const bare = sources.filter(({ f, s }) => !f.endsWith('queryKeys.ts') && /invalidateQueries\(\s*\)/.test(s)).map(({ f }) => path.relative(SRC, f));
  expect(bare).toEqual([]);
});

test('a write refreshes the roots that read what it changed', async () => {
  const keys: unknown[] = [];
  const client = { invalidateQueries: async (f?: { queryKey?: readonly unknown[] }) => { keys.push(f?.queryKey?.[0]); } };
  await invalidate(client, 'acknowledgeAlert', [qk.inbox]);
  expect(keys.sort()).toEqual(['contracts', 'diagnosticsNotifications', 'inboxUnread', 'plan'].sort());
  keys.length = 0;
  await invalidate(client, 'clearReview');
  expect(keys.sort()).toEqual(['sourcesReview', 'today', 'transaction', 'transactionSummary', 'transactions'].sort());
  // A write to the transactions also reaches the screens that show their review flags.
  expect(rootsReading(['transactions'])).toEqual(expect.arrayContaining(['transactionSummary', 'money', 'changed', 'budgets']));
  for (const kind of Object.keys(WRITE_AREAS)) expect(rootsReading(WRITE_AREAS[kind as keyof typeof WRITE_AREAS]).length).toBeGreaterThan(0);
});

test('after a sync: what changed, Today alone for a new sync time, nothing for nothing', async () => {
  const keys: unknown[] = [];
  const client = { invalidateQueries: async (f?: { queryKey?: readonly unknown[] }) => { keys.push(f?.queryKey?.[0]); } };
  await invalidateForSync(client, noChanges());
  expect(keys).toEqual([]);
  await invalidateForSync(client, { ...noChanges(), lastSync: true });
  expect(keys.sort()).toEqual(['settingsSnapshot', 'today']); // Sources shows the last update too
  keys.length = 0;
  await invalidateForSync(client, { ...noChanges(), tasks: 2 });
  expect(keys.sort()).toEqual(['agenda', 'agendaPast', 'marker']);
});

// Winkels: the store list ([qk.stores, …], also a shop name's link) and one store ([qk.store, key, …]) are registered
// roots; a store write refreshes what names a store and that one store, new rows or a sync that refined the stores reach both.
test('the store screens: their own write reaches what names a store and narrows to one store; new rows and a store sync reach them', async () => {
  const { invalidateStore } = require('../useStoreDetail');
  const keys: unknown[][] = [];
  const client = { invalidateQueries: async (f?: { queryKey?: readonly unknown[] }) => { keys.push([...(f?.queryKey ?? [])]); } };
  await invalidateStore(client, 'name:LIDL');
  expect(keys).toEqual([['money'], ['moneyShops'], ['moneyProducts'], ['changed'], ['productPrices'], ['stores'], ['listDetail'], ['listPrices'], ['store', 'name:LIDL']]);
  expect(rootsReading(WRITE_AREAS.storeEdit)).toEqual(['money', 'moneyShops', 'moneyProducts', 'changed', 'productPrices', 'stores', 'store', 'listDetail', 'listPrices']); // Money's by-shop rows, What changed and a product's prices name the stores, a list's detail names its stores, and its prices compare in them
  for (const kind of ['setCategory', 'scan', 'purchase', 'import', 'bank', 'senderConfirm'] as const) expect(rootsReading(WRITE_AREAS[kind])).toEqual(expect.arrayContaining(['stores', 'store']));
  keys.length = 0;
  await invalidateForSync(client, { ...noChanges(), stores: true });
  expect(keys.map((k) => k[0]).sort()).toEqual(['changed', 'listDetail', 'listPrices', 'money', 'moneyProducts', 'moneyShops', 'productPrices', 'store', 'stores']);
});

// Clarity C10 counts a refund or an invoice mail as a mail change only; these pages show what such a mail alters.
test('a mail change also reads the product pages and the receipt again; the category page follows accounts and categories', () => {
  expect(rootsReading(['mail'])).toEqual(expect.arrayContaining(['product', 'groceries', 'subcategory', 'receipt']));
  // Without a budget it is the category's Money row, which leaves out money to own savings and names the category.
  for (const area of ['accounts', 'categories'] as const) expect(rootsReading([area])).toContain('category');
});

// A sync that only brought an order mail: the order's shop, product and receipt rows are new.
test('after a sync that only brought mail, Money, What changed, the receipts and the prices are read again', async () => {
  const keys: unknown[] = [];
  const client = { invalidateQueries: async (f?: { queryKey?: readonly unknown[] }) => { keys.push(f?.queryKey?.[0]); } };
  await invalidateForSync(client, { ...noChanges(), mail: true });
  expect(keys).toEqual(expect.arrayContaining(['money', 'changed', 'receiptsList', 'productPrices', 'analytics']));
});

// Shopping lists: the overview and one list read the lists; a sync that renewed or ticked one reaches both.
test('the list screens: lists and listDetail read the lists area; a sync that changed a list refreshes them', () => {
  expect(rootsReading(['lists'])).toEqual(expect.arrayContaining(['lists', 'listDetail']));
  expect(syncAreas({ ...noChanges(), lists: true })).toEqual(['lists']);
  expect(WRITE_AREAS.listEdit).toEqual(['lists', 'outbox']); // a shared list's write also fills the outbox
});

// Household sharing: the sharing screens read the sharing area and the settings; a sync that moved sharing refreshes them.
test('the sharing screens: sharing reads sharing + settings; a sync that moved sharing refreshes it', async () => {
  expect(QUERY_READS.sharing).toEqual(['sharing', 'settings', 'outbox']);
  expect(WRITE_AREAS.sharingEdit).toEqual(['sharing', 'settings']);
  expect(syncAreas({ ...noChanges(), share: true })).toEqual(['sharing']);
  expect(rootsReading(['sharing']).sort()).toEqual(['agenda', 'due', 'explain', 'goals', 'health', 'liabilities','listDetail', 'marker', 'money', 'moneyProducts', 'moneyShops', 'period', 'settingsSnapshot', 'shareSplitSetup', 'sharing', 'sharingSplit', 'store', 'translationSettings', 'wishlist']); // the hub's Sharing row counts the members; the screens with markers follow the switches
});

// Sharing S2: a split or a settle-up refreshes plan, sharing (and the bank rows for a settle); never today, plan or fixed gain 'sharing'.
test('sharing S2: split and settle writes, the sharingSplit read, and no sharing on today, plan or fixed', () => {
  expect(WRITE_AREAS.splitEdit).toEqual(['plan', 'sharing']);
  expect(WRITE_AREAS.settleUp).toEqual(['plan', 'sharing', 'transactions']);
  expect(QUERY_READS.sharingSplit).toEqual(['sharing', 'plan', 'transactions']);
  for (const k of ['today', 'plan', 'fixed'] as const) expect(QUERY_READS[k]).not.toContain('sharing');
});

// A price check writes only quotes and verdicts: it refreshes the prices, never the list page or its suggestions (it ran up to twice a second).
test('a price check refreshes listPrices only; a bank sync reaches the prices through the usual store', () => {
  expect(WRITE_AREAS.listPrices).toEqual(['prices']);
  expect(rootsReading(WRITE_AREAS.listPrices)).toEqual(['listPrices']);
  expect(rootsReading(['transactions'])).toContain('listPrices');
});

// Gate fix A1-A3: the purchase screens read the markers, the Private switch reaches the store screen, and every write to a
// shared type refreshes the "N changes waiting" count (they also write the outbox).
test('sharing gate: purchase screens read sharing; Private reaches the store; shared-type writes name sharing', () => {
  expect(QUERY_READS.liabilities).toEqual(expect.arrayContaining(['sharing', 'settings']));
  expect(QUERY_READS.store).toContain('sharing');
  expect(WRITE_AREAS.setPrivate).toContain('receipts');
  expect(QUERY_READS.marker).toContain('receipts');
  for (const kind of ['listEdit', 'agendaEdit', 'taskAction', 'planEdit', 'planAlerts', 'purchase', 'liabilityEdit', 'answerQuestion'] as const) {
    expect(rootsReading(WRITE_AREAS[kind])).toContain('sharing');
    if (kind !== 'purchase') expect(rootsReading(WRITE_AREAS[kind])).not.toContain('settingsSnapshot'); // only the waiting count, not every screen that reads sharing (a purchase writes receipts, which the hub reads anyway)
  }
});

test('closed alert rows alone refresh the alerts', () => {
  expect(syncAreas({ ...noChanges(), alertsClosed: true })).toEqual(['alerts']);
});

// Money's two other lists are read apart from the page: whatever refreshes the page refreshes them.
test('By shop and By product are refreshed by every write that refreshes Money', () => {
  expect(QUERY_READS.moneyShops).toEqual(QUERY_READS.money);
  expect(QUERY_READS.moneyProducts).toEqual(QUERY_READS.money);
});

// T7-f: an order mail alone brings a pay-later part, so Due reads the mail too.
test('a mail that brings a pay-later order refreshes Due', () => {
  expect(rootsReading(['mail'])).toContain('due');
});

// Clarity C6: a sheet and the page it explains are read again together. The Health card reads what its sheet reads.
test('a cash note while Health is open reads it again, as do the other writes that move its figures', () => {
  for (const kind of ['cash', 'splitEdit', 'budgetLimits'] as const) expect([kind, rootsReading(WRITE_AREAS[kind]).includes('health')]).toEqual([kind, true]);
  expect(rootsReading(['accounts'])).toContain('health'); // a sync that only brought a new savings balance
});

test('an order mail while Outstanding is open reads the page again, with its explanation', () => {
  expect(rootsReading(syncAreas({ ...noChanges(), mail: true }))).toEqual(expect.arrayContaining(['liabilities', 'explain']));
});

test('a new translation, and what the owner sets about them, reach the pages that show a received text', () => {
  expect(rootsReading(['translations'])).toEqual(['transaction', 'agenda', 'agendaPast', 'receipt', 'translationSettings']); // its page counts what was sent
  expect(rootsReading(['settings'])).toEqual(expect.arrayContaining(['transaction', 'receipt']));
});

test('a change of the key, the names or the switch of the translation refreshes the pages that show received texts, and its own', async () => {
  const keys: unknown[] = [];
  const client = { invalidateQueries: async (f?: { queryKey?: readonly unknown[] }) => { keys.push(f?.queryKey?.[0]); } };
  await invalidate(client, 'incomingText');
  expect(keys.sort()).toEqual(['agenda', 'agendaPast', 'receipt', 'transaction', 'translationSettings']);
  // The household is on the list of names, a sync counts characters, the model's last answer is on the page.
  for (const area of ['settings', 'sharing', 'translations', 'ai'] as const) expect(rootsReading([area])).toContain('translationSettings');
});

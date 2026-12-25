import { createMemoryImageStore } from '@/integrations/images/providers/memory';
import { __setImageStoreForTests } from '@/integrations/images/registry';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { raiseAlert } from '@/data/repos/alerts';
import { deleteCommitment, saveCommitment, saveIncome } from '@/data/repos/planWrite';
import { OWNER_VERDICT, saveVerdicts, verdictsFor } from '@/data/repos/shopping';
import { setSetting } from '@/data/repos/settings';
import { insertTask } from '@/data/repos/tasks';
import { alerts } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { onTaskSaved } from '@/services/alerts/tasks';
import { RESET_AREAS, resetArea, resetEverything } from '../reset';

const mockLogout: Record<string, jest.Mock> = { lidl: jest.fn(async () => {}), ah: jest.fn(async () => { throw new Error('offline'); }) };
const mockCleared: string[] = [];
const mockSecretDeleted: string[] = [];
jest.mock('@/integrations/receipts/registry', () => ({
  receiptSources: () => [{ id: 'lidl', logout: (...a: unknown[]) => mockLogout.lidl(...a) }, { id: 'ah', logout: (...a: unknown[]) => mockLogout.ah(...a) }],
}));
jest.mock('@/integrations/bank/credentials', () => ({ clearCredentials: async () => { mockCleared.push('eb'); } }));
jest.mock('@/integrations/bank/registry', () => ({ defaultAggregator: () => ({ storagePrefix: 'eb' }) }));
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ delete: async (k: string) => { mockSecretDeleted.push(k); } }) }));
const mockLogCleared = jest.fn();
jest.mock('@/lib/logStore', () => ({ clearLogFiles: () => mockLogCleared() }));
beforeEach(() => { mockLogout.lidl.mockClear(); mockLogout.ah.mockClear(); mockCleared.length = 0; mockSecretDeleted.length = 0; mockLogCleared.mockClear(); });

// The disconnects talk to the keystore and the provider; here they only forget the row, as they do after that.
jest.mock('@/integrations/bank/connect', () => ({ disconnect: (db: never, _c: unknown, id: number) => jest.requireActual('@/data/repos/bankConnections').deleteConnection(db, id) }));
jest.mock('@/integrations/mail/oauth', () => ({
  disconnectMailbox: async (db: { run: (s: unknown) => Promise<unknown> }, id: number) => {
    const { sql } = jest.requireActual('drizzle-orm');
    await db.run(sql`delete from mail_messages where mail_account_id = ${id}`);
    await db.run(sql`delete from mail_accounts where id = ${id}`);
  },
}));
// A delete settles a tick later, as a real one does: reset must wait for it.
const mockDone: string[] = [];
beforeAll(() => __setImageStoreForTests({ ...createMemoryImageStore(), delete: (uri: string) => new Promise<void>((r) => setTimeout(() => { mockDone.push(uri); r(); }, 5)) }));
afterAll(() => __setImageStoreForTests());

const count = (raw: ReturnType<typeof makeTestDb>['raw'], table: string, where = '') => (raw.prepare(`select count(*) n from ${table} ${where}`).get() as { n: number }).n;

// Foreign keys are on in the test db: a reference a reset forgets fails its delete.
test.each(RESET_AREAS)('resetting %s on the demo data empties that area and nothing breaks', async (area) => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  const before = { tx: count(raw, 'transactions'), commitments: count(raw, 'commitments'), receipts: count(raw, 'receipts'), mailReceipts: count(raw, 'receipts', `where source = 'mail'`), orderSpend: count(raw, 'transactions', `where dedupe_hash like 'receipt:%'`) };
  await resetArea(db, area);
  const empty: Record<string, string[]> = {
    transactions: ['transactions', 'liability_payments', 'sync_runs'],
    banks: ['transactions', 'accounts', 'bank_connections'],
    shops: ['merchant_rules', 'store_variants', 'store_pair_decisions'],
    plan: ['commitments', 'income_sources', 'budgets', 'goals', 'liabilities', 'wishlist', 'cash_log'],
    receipts: ['receipts', 'receipt_items'],
    mail: ['mail_accounts', 'mail_messages', 'tasks'],
  };
  for (const table of empty[area]) expect([table, count(raw, table)]).toEqual([table, 0]);
  // The other areas stay.
  // A pay-later order's spend row (receipt:<id>) goes with its receipt, from either area.
  if (area !== 'transactions' && area !== 'banks') expect(count(raw, 'transactions')).toBe(before.tx - (area === 'receipts' || area === 'mail' ? before.orderSpend : 0));
  if (area !== 'plan') expect(count(raw, 'commitments')).toBe(before.commitments);
  if (area !== 'receipts') expect(count(raw, 'receipts')).toBe(before.receipts - (area === 'mail' ? before.mailReceipts : 0));
  if (area === 'mail') expect(count(raw, 'receipts', `where source = 'mail'`)).toBe(0); // an order e-mail is a receipt: it goes with its mailbox
});

test('resetting shops opens every row the owner did not file for the classifier, and keeps the owner\'s own', async () => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  raw.exec(`update transactions set category_source = 'manual' where id = (select min(id) from transactions)`);
  const manual = count(raw, 'transactions', `where category_source = 'manual' and category_id is not null`);
  await resetArea(db, 'shops');
  expect(count(raw, 'transactions', `where merchant_key <> '' and (category_source is null or category_source <> 'manual')`)).toBe(0);
  expect(count(raw, 'transactions', `where category_source = 'manual' and category_id is not null`)).toBe(manual);
});

// Clarity C11 (S-52): what the owner said about a product belongs to the shopping lists.
test('what the owner said of a product on a list stays when the shops are reset, and goes with the lists', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  await saveVerdicts(db, [{ wantedNorm: 'melk', store: 'lidl', titleNorm: 'pak melk', unit: 'l', sizeNorm: 1, verdict: 'use', yes: null, promptVersion: OWNER_VERDICT, judgedAt: '2026-10-05T10:00:00.000Z' }]);
  await resetArea(db, 'shops');
  expect(await verdictsFor(db, ['melk'])).toHaveLength(1);
  await resetArea(db, 'plan');
  expect(await verdictsFor(db, ['melk'])).toHaveLength(0);
});

// Clarity C6: the seeding of the six yearly costs remembers the ones deleted, and the ones the owner had under that name; "Reset plan" forgets that with the plan.
test('after the plan was reset, a main income brings all six yearly costs back', async () => {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
  const idOf = (sql: string) => (raw.prepare(sql).get() as { id: number }).id;
  const income = () => saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 25, month: null, makePrimary: true });
  await saveCommitment(db, { label: 'Vakantie', amountCents: 100000, cadence: 'yearly', dueDay: 1, dueMonth: 7, categoryId: idOf(`select id from categories where key = 'vakantie'`) });
  await income();
  await deleteCommitment(db, idOf(`select id from commitments where merchant_key = 'calendar:apk-onderhoud'`));
  await income();
  const seeds = () => count(raw, 'commitments', `where merchant_key like 'calendar:%'`);
  expect(seeds()).toBe(4);
  await resetArea(db, 'plan');
  expect(count(raw, 'commitments')).toBe(0);
  await income();
  expect([seeds(), count(raw, 'commitments')]).toEqual([6, 6]);
});

test('reset everything: a first run, with the taxonomy, AI settings, language and theme kept', async () => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  await setSetting(db, 'lang', 'nl');
  await setSetting(db, 'ai.default', { provider: 'x' });
  await setSetting(db, 'payday', 24);
  const categories = count(raw, 'categories');
  await resetEverything(db);
  for (const table of ['transactions', 'accounts', 'commitments', 'receipts', 'purchases', 'mail_accounts', 'chat_messages', 'merchant_rules']) expect([table, count(raw, table)]).toEqual([table, 0]);
  expect(count(raw, 'categories')).toBe(categories);
  expect((raw.prepare(`select key from settings order by key`).all() as { key: string }[]).map((r) => r.key)).toEqual(['ai.default', 'lang']);
});

describe('shopping lists', () => {
  const seedItem = async () => {
    const { db, raw } = makeTestDb();
    await seedDemo(db, null);
    const receiptItemId = (raw.prepare('select id from receipt_items limit 1').get() as { id: number }).id;
    raw.prepare('update shopping_items set receipt_item_id = ?, paid_cents = 199 where id = (select min(id) from shopping_items)').run(receiptItemId);
    return { db, raw };
  };

  test('resetting receipts keeps the list items and frees their receipt link and amount paid', async () => {
    const { db, raw } = await seedItem();
    const items = count(raw, 'shopping_items');
    await resetArea(db, 'receipts');
    expect(count(raw, 'shopping_items')).toBe(items);
    expect(count(raw, 'shopping_items', 'where receipt_item_id is not null or paid_cents is not null')).toBe(0);
  });

  test('resetting the plan empties the lists, items, word links and quotes, and what the settings keep about lists', async () => {
    const { db, raw } = await seedItem();
    for (const key of ['list.skipped.2026-09-28', 'list.check.1', 'list.planned.1']) await setSetting(db, key, true);
    await resetArea(db, 'plan');
    for (const t of ['shopping_items', 'shopping_lists', 'shopping_word_links', 'price_quotes']) expect([t, count(raw, t)]).toEqual([t, 0]);
    expect(count(raw, 'settings', "where key like 'list.%'")).toBe(0);
  });
});

test('resetting receipts awaits every photo delete before it returns (a reload may follow)', async () => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  raw.prepare("update receipts set image_path = 'file:///doc/receipts/2026/a.jpg' where id = (select min(id) from receipts)").run();
  mockDone.length = 0;
  await resetArea(db, 'receipts');
  expect(mockDone.length).toBeGreaterThan(0);
  expect(mockDone).toContain('file:///doc/receipts/2026/a.jpg');
});

// S8 and U12: a reset forgets the store sign-ins (a failing logout does not stop it), the source rows and the logs.
test('resetting receipts logs out every store, drops the source rows and truncates the logs', async () => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  raw.exec("insert into receipt_sources (source_id, status, updated_at) values ('lidl', 'ok', 't')");
  await resetArea(db, 'receipts');
  expect(mockLogout.lidl).toHaveBeenCalledTimes(1);
  expect(mockLogout.ah).toHaveBeenCalledTimes(1);
  expect(count(raw, 'receipt_sources')).toBe(0);
  expect(mockLogCleared).toHaveBeenCalled();
});

test('reset everything also forgets the bank application and the backup passphrase', async () => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  await resetEverything(db);
  expect(mockLogout.lidl).toHaveBeenCalled();
  expect(count(raw, 'receipt_sources')).toBe(0);
  expect(mockCleared).toEqual(['eb']);
  expect(mockSecretDeleted).toContain('backup.passphrase');
  expect(mockLogCleared).toHaveBeenCalled();
});

// Clarity C1: an order e-mail is a receipt; a pay-later one also has a spend row (dedupe receipt:<id>) and a debt that points at it.
describe('mail and receipt orders', () => {
  const seeded = async () => {
    const t = makeTestDb();
    await seedDemo(t.db, null);
    await setSetting(t.db, 'receipt.dismissed.x', true);
    return t;
  };
  test('resetting mail takes the mail receipts and the pay-later spend row, frees the debt, and keeps the owner\'s tombstones', async () => {
    const { db, raw } = await seeded();
    expect(count(raw, 'transactions', `where dedupe_hash like 'receipt:%'`)).toBeGreaterThan(0);
    await resetArea(db, 'mail');
    expect(count(raw, 'receipts', `where source = 'mail'`)).toBe(0);
    expect(count(raw, 'transactions', `where dedupe_hash like 'receipt:%'`)).toBe(0);
    expect(count(raw, 'liability_purchases', 'where receipt_id is not null')).toBe(0);
    expect(count(raw, 'liability_purchases', 'where transaction_id is not null')).toBe(0);
    expect(count(raw, 'settings', `where key = 'receipt.dismissed.x'`)).toBe(1);
  });
  test('resetting mail takes the reminders and rows of the to-dos it deletes, and no other', async () => {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    const now = new Date('2026-09-20T10:00:00Z');
    const add = () => insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Dentist', summary: null, sender: 'a@b.nl', startsAt: '2026-09-22T09:00', endsAt: null, dueAt: null, place: null, urgency: 0, confidence: 0.9, needsCheck: 0, change: null, createdAt: 't', sourceRef: null });
    await onTaskSaved(db, (await add())!, now);
    await raiseAlert(db, { kind: 'commitment_due', dedupeKey: 'commitment_due:1:2099-01-03', severity: 'info', payload: {}, scheduleAt: '2099-01-01T19:00:00', route: null }, now);
    const keys = async () => (await db.select().from(alerts)).map((a) => a.dedupeKey);
    expect(await keys()).toEqual(['task_urgent:1', 'appointment_soon:1:2026-09-22', 'commitment_due:1:2099-01-03']);
    await resetArea(db, 'mail');
    expect(await keys()).toEqual(['commitment_due:1:2099-01-03']);
  });

  test('the remembered invoice numbers go with the fixed costs, not with the mail', async () => {
    const { db, raw } = await seeded();
    await setSetting(db, 'invoice.ref:VATTENFALL:f-1', { commitmentId: 1, cents: 100, amount: 100, sure: true });
    await setSetting(db, 'invoice.newest:1', '2026-09-01T08:00:00Z');
    await resetArea(db, 'mail');
    expect(count(raw, 'settings', "where key like 'invoice.%'")).toBe(2);
    await resetArea(db, 'plan');
    expect(count(raw, 'settings', "where key like 'invoice.%'")).toBe(0);
  });
  test('resetting receipts drops the tombstones and the pay-later spend row', async () => {
    const { db, raw } = await seeded();
    await resetArea(db, 'receipts');
    expect(count(raw, 'transactions', `where dedupe_hash like 'receipt:%'`)).toBe(0);
    expect(count(raw, 'liability_purchases', 'where receipt_id is not null')).toBe(0);
    expect(count(raw, 'settings', `where key like 'receipt.dismissed.%'`)).toBe(0);
  });
  // Clarity C11: a price check keeps the lines it found, up to 30 days. "Delete my receipts" means those too.
  test.each(['receipts', 'mail'] as const)('resetting %s takes the receipt lines kept as prices; the shops\' own prices stay', async (area) => {
    const { db, raw } = await seeded();
    raw.exec(`insert into price_quotes (query_norm, store_key, source_id, kind, title, price_cents, fetched_at) values ('melk', 'lidl', 'receipts', 'receipt', 'HUISMERK MELK', 99, '2026-09-03')`);
    await setSetting(db, 'list.check.1', { store: 'lidl' }); // worked out from them, perhaps
    const others = count(raw, 'price_quotes', `where kind <> 'receipt'`);
    expect(others).toBeGreaterThan(0);
    await resetArea(db, area);
    expect(count(raw, 'price_quotes', `where kind = 'receipt'`)).toBe(0);
    expect(count(raw, 'price_quotes')).toBe(others);
    expect(count(raw, 'settings', `where key like 'list.check.%'`)).toBe(0);
  });
  test('resetting transactions works each liability balance out again from its purchases (a payment that went with its bank row is not kept)', async () => {
    const { db, raw } = await seeded();
    raw.exec(`insert into liability_payments (liability_id, transaction_id, amount_cents, date) values (1, (select id from transactions order by id limit 1), 3000, '2026-09-01')`);
    await resetArea(db, 'transactions');
    expect(raw.prepare(`select current_balance_cents b, balance_source s from liabilities where id = 1`).get()).toEqual({ b: 10300, s: 'derived' });
    expect(count(raw, 'liability_payments')).toBe(0);
  });
});

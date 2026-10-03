import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { setSetting } from '@/data/repos/settings';
import { RESET_AREAS, resetArea, resetEverything } from '../reset';

// The disconnects talk to the keystore and the provider; here they only forget the row, as they do after that.
jest.mock('@/integrations/bank/connect', () => ({ disconnect: (db: never, _c: unknown, id: number) => jest.requireActual('@/data/repos/bankConnections').deleteConnection(db, id) }));
jest.mock('@/integrations/mail/oauth', () => ({
  disconnectMailbox: async (db: { run: (s: unknown) => Promise<unknown> }, id: number) => {
    const { sql } = jest.requireActual('drizzle-orm');
    await db.run(sql`delete from mail_messages where mail_account_id = ${id}`);
    await db.run(sql`delete from mail_accounts where id = ${id}`);
  },
}));
jest.mock('@/services/backup/platform', () => ({ platform: { deleteFile: () => undefined } }));

const count = (raw: ReturnType<typeof makeTestDb>['raw'], table: string, where = '') => (raw.prepare(`select count(*) n from ${table} ${where}`).get() as { n: number }).n;

// Foreign keys are on in the test db: a reference a reset forgets fails its delete.
test.each(RESET_AREAS)('resetting %s on the demo data empties that area and nothing breaks', async (area) => {
  const { db, raw } = makeTestDb();
  await seedDemo(db, null);
  const before = { tx: count(raw, 'transactions'), commitments: count(raw, 'commitments'), receipts: count(raw, 'receipts') };
  await resetArea(db, area);
  const empty: Record<string, string[]> = {
    transactions: ['transactions', 'liability_payments', 'sync_runs'],
    banks: ['transactions', 'accounts', 'bank_connections'],
    shops: ['merchant_rules', 'store_variants', 'store_pair_decisions'],
    plan: ['commitments', 'income_sources', 'budgets', 'goals', 'contracts', 'liabilities', 'wishlist', 'cash_log'],
    receipts: ['receipts', 'receipt_items'],
    mail: ['mail_accounts', 'mail_messages', 'tasks'],
  };
  for (const table of empty[area]) expect([table, count(raw, table)]).toEqual([table, 0]);
  // The other areas stay.
  if (area !== 'transactions' && area !== 'banks') expect(count(raw, 'transactions')).toBe(before.tx);
  if (area !== 'plan') expect(count(raw, 'commitments')).toBe(before.commitments);
  if (area !== 'receipts') expect(count(raw, 'receipts')).toBe(before.receipts);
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

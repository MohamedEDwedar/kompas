import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { createMemoryImageStore } from '@/integrations/images/providers/memory';
import { __setImageStoreForTests } from '@/integrations/images/registry';
import { applyKeepHistory, historyCutoff } from '../history';

const mockDeleted: string[] = [];
beforeAll(() => __setImageStoreForTests({ ...createMemoryImageStore(), delete: async (uri: string) => void mockDeleted.push(uri) }));
afterAll(() => __setImageStoreForTests());

test('the cut-off day', () => {
  const now = new Date('2026-10-03T10:00:00Z');
  expect(historyCutoff('1y', now)).toBe('2025-10-03');
  expect(historyCutoff('2y', now)).toBe('2024-10-03');
  expect(historyCutoff('all', now)).toBeNull();
});

// Foreign keys are on in the test db, so a reference the prune forgets fails the delete.
test('keep 1 year: old rows go, newer rows lose their links to them, fixed costs stay', async () => {
  const { raw, db } = makeTestDb();
  raw.exec(`insert into accounts (id, iban, provider, currency, name, role, in_budget, created_at) values (1, 'NL91ABNA0417164300', 'camt', 'EUR', 'x', 'current', 1, 'now');
    insert into categories (id, key, name, kind) values (900, 'testcat', 'Test', 'fixed');
    insert into commitments (id, label, amount_cents, cadence, category_id, confirmed) values (1, 'Vattenfall', -9300, 'monthly', 900, 1);
    insert into receipts (id, source, merchant, purchased_at, total_cents, image_path, status, created_at) values
      (1, 'photo', 'Lidl', '2025-06-01', 500, 'file:///r/old.jpg', 'parsed', 'now'), (2, 'photo', 'Lidl', '2026-06-01', 700, null, 'parsed', 'now');
    insert into receipt_items (receipt_id, name, qty, line_total_cents) values (1, 'melk', 1, 500);
    insert into transactions (id, account_id, booking_date, amount_cents, description_raw, merchant_key, source, dedupe_hash, created_at, receipt_id, commitment_id) values
      (1, 1, '2025-06-01', -500, 'd', 'k', 'camt', 'a', 'now', 1, 1), (2, 1, '2026-06-01', -700, 'd', 'k', 'camt', 'b', 'now', null, 1),
      (3, 1, '2025-01-01', -2000, 'd', 'k', 'camt', 'c', 'now', null, null);
    update receipts set transaction_id = 1 where id = 2;
    insert into purchases (id, source, merchant, merchant_key, purchased_at, total_cents, status, transaction_id, receipt_id, created_at) values
      (1, 'mail', 'Bol', 'k', '2025-05-01', 900, 'matched', 1, null, 'now'), (2, 'mail', 'Bol', 'k', '2026-05-01', 900, 'matched', 3, 1, 'now');
    insert into purchase_items (purchase_id, name, line_total_cents) values (1, 'boek', 900);
    insert into wishlist (label, amount_cents, created_at, decide_after, status, transaction_id) values ('fiets', 2000, 'now', 'now', 'bought', 3);
    insert into liabilities (id, label, provider, opening_balance_cents, current_balance_cents, updated_at) values (1, 'Klarna', 'klarna', 0, 0, 'now');
    insert into liability_purchases (liability_id, merchant, amount_cents, plan, instalments, remaining_cents, source, transaction_id, created_at) values (1, 'Zalando', 2000, 'in_3', 3, 0, 'bank', 3, 'now');
    insert into liability_payments (liability_id, transaction_id, amount_cents, date) values (1, 3, 667, '2025-01-01');`);
  await setSetting(db, 'history.keep', '1y');
  expect(await applyKeepHistory(db, new Date('2026-10-03T10:00:00Z'))).toBe(4);
  const ids = (t: string) => (raw.prepare(`select id from ${t} order by id`).all() as { id: number }[]).map((r) => r.id);
  expect(ids('transactions')).toEqual([2]);
  expect(ids('receipts')).toEqual([2]);
  expect(ids('purchases')).toEqual([2]);
  expect(ids('receipt_items')).toEqual([]);
  expect(ids('purchase_items')).toEqual([]);
  expect(ids('liability_payments')).toEqual([]);
  expect(ids('commitments')).toEqual([1]);
  expect(raw.prepare('select transaction_id t, receipt_id r from purchases').get()).toEqual({ t: null, r: null });
  expect(raw.prepare('select transaction_id t from receipts').get()).toEqual({ t: null });
  expect(raw.prepare('select transaction_id t from wishlist').get()).toEqual({ t: null });
  expect(mockDeleted).toEqual(['file:///r/old.jpg', 'file:///r/old-2.jpg']);
});

test('everything (the default) keeps everything', async () => {
  const { db } = makeTestDb();
  expect(await applyKeepHistory(db, new Date('2026-10-03T10:00:00Z'))).toBe(0);
});

// An old pay-later order (a mail receipt): the debt that points at the receipt lets go of it instead of failing the delete.
test('keep 1 year: a newer pay-later debt of an old receipt loses its receipt link', async () => {
  const { raw, db } = makeTestDb();
  raw.exec(`insert into receipts (id, source, merchant, purchased_at, total_cents, status, created_at) values (1, 'mail', 'bol.com', '2025-06-01', 10300, 'confirmed', 'now');
    insert into liabilities (id, label, provider, opening_balance_cents, current_balance_cents, updated_at) values (1, 'Klarna', 'klarna', 10300, 10300, 'now');
    insert into liability_purchases (liability_id, merchant, amount_cents, plan, instalments, remaining_cents, source, receipt_id, created_at) values (1, 'bol.com', 10300, 'in_3', 3, 10300, 'mail', 1, 'now');`);
  await setSetting(db, 'history.keep', '1y');
  await applyKeepHistory(db, new Date('2026-10-03T10:00:00Z'));
  expect(raw.prepare('select receipt_id r from liability_purchases').get()).toEqual({ r: null });
  expect(raw.prepare('select count(*) n from receipts').get()).toEqual({ n: 0 });
});

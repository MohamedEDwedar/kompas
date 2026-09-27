import { makeTestDb } from '@/data/__tests__/testDb';
import { deleteMailAccount, hasMessage, insertMailAccount, insertMessage, listMailAccounts, listSenders, markProcessed, setSenderStatus, updateMailAccount, upsertSender } from '../mail';
import { mailMessages } from '@/data/schema';

// Phase 6c Task 3: the mailbox, sender and message stores (headers only; bodies are never kept, §25.6).
const NOW = '2026-09-13T10:00:00.000Z';

test('a mailbox is stored, updated and removed', async () => {
  const { db } = makeTestDb();
  const id = await insertMailAccount(db, { provider: 'gmail_api', address: 'mo@gmail.com', display: 'm•@gmail.com', status: 'connected', secretRef: '', createdAt: NOW });
  await updateMailAccount(db, id, { secretRef: `mail.token.${id}`, lastSync: NOW });
  expect(await listMailAccounts(db)).toEqual([expect.objectContaining({ id, provider: 'gmail_api', status: 'connected', secretRef: `mail.token.${id}`, lastSync: NOW })]);
  await deleteMailAccount(db, id);
  expect(await listMailAccounts(db)).toEqual([]);
});

test('senders are upserted by address pattern; their status changes', async () => {
  const { db } = makeTestDb();
  const a = await upsertSender(db, { addressPattern: 'noreply@bol.com', displayName: 'bol.com', kindHint: 'purchase', status: 'active', seeded: 1 }, NOW);
  expect(await upsertSender(db, { addressPattern: 'noreply@bol.com', displayName: 'bol.com', kindHint: 'purchase', status: 'proposed', seeded: 0 }, NOW)).toBe(a);
  await upsertSender(db, { addressPattern: 'info@thuisbezorgd.nl', displayName: 'Thuisbezorgd', kindHint: null, status: 'proposed', seeded: 0 }, NOW);
  expect((await listSenders(db, 'active')).map((s) => s.displayName)).toEqual(['bol.com']);
  const [p] = await listSenders(db, 'proposed');
  await setSenderStatus(db, p.id, 'blocked');
  expect((await listSenders(db, 'blocked')).map((s) => s.displayName)).toEqual(['Thuisbezorgd']);
});

test('a message is seen once per mailbox and marked processed', async () => {
  const { db } = makeTestDb();
  const id = await insertMessage(db, { mailAccountId: 1, messageId: '18f0aa', sender: 'noreply@bol.com', subject: 'Je bestelling', receivedAt: NOW });
  expect(await hasMessage(db, 1, '18f0aa')).toBe(true);
  expect(await hasMessage(db, 2, '18f0aa')).toBe(false);
  await markProcessed(db, id, 'purchase', 7, NOW);
  expect((await db.select().from(mailMessages))[0]).toMatchObject({ classification: 'purchase', purchaseId: 7, processedAt: NOW });
});

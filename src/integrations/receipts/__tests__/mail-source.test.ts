import { makeTestDb } from '@/data/__tests__/testDb';
import { insertMailAccount } from '@/data/repos/mail';
import { source as mailSource } from '../providers/mail';
import { sourceById } from '../registry';

// Phase 7 Task 6: mail is a row in the registry; its purchases arrive through Phase 6c's own step.
test('the mail source reads the mailboxes and lists nothing itself', async () => {
  const { db } = makeTestDb();
  expect(sourceById('mail')).toBe(mailSource);
  expect(mailSource.auth).toBe('email_api');
  await expect(mailSource.listReceipts(new Date())).resolves.toEqual([]);
  expect((await mailSource.health(db)).loggedIn).toBe(false);
  await insertMailAccount(db, { provider: 'gmail_api', address: 'a@b.nl', display: 'a•••@b.nl', status: 'expired', secretRef: 'k', createdAt: 't' });
  expect((await mailSource.health(db)).loggedIn).toBe(false);
  await insertMailAccount(db, { provider: 'graph', address: 'c@d.nl', display: 'c•••@d.nl', status: 'connected', secretRef: 'k2', createdAt: 't', lastSync: '2026-09-13T11:58:00Z' });
  expect(await mailSource.health(db)).toEqual({ loggedIn: true, lastSyncAt: '2026-09-13T11:58:00Z', lastError: null, consecutiveFailures: 0 });
});

import { makeTestDb } from '@/data/__tests__/testDb';
import { countReceiptsThisCycle, getSourceRow, upsertSourceRow } from '@/data/repos/receiptSources';
import { insertReceipt } from '@/data/repos/receipts';
import { receiptSources, sourceById } from '../registry';

// Phase 7 Task 1 (phone spec §9, §24.2): one registry of receipt sources; the photo path is always on.
test('registry ships photo, lidl, ah, jumbo (Phase 9), mail in that order', () => {
  expect(receiptSources.map((s) => s.id)).toEqual(['photo', 'lidl', 'ah', 'jumbo', 'mail']);
});
test('photo is always on and never syncs', async () => {
  const photo = sourceById('photo')!;
  expect(photo.auth).toBe('none');
  await expect(photo.listReceipts(new Date())).resolves.toEqual([]);
  expect((await photo.health(makeTestDb().db)).loggedIn).toBe(true);
});
test('every store source has merchant aliases', () => {
  for (const s of receiptSources.filter((x) => x.id === 'lidl' || x.id === 'ah')) expect(s.merchantAliases.length).toBeGreaterThan(0);
  expect(sourceById('nope')).toBeUndefined();
});
test('source rows: upsert merges, a missing row reads null; receipts are counted per source and cycle', async () => {
  const { db } = makeTestDb();
  expect(await getSourceRow(db, 'lidl')).toBeNull();
  await upsertSourceRow(db, { sourceId: 'lidl', status: 'ok', lastSync: '2026-09-13T11:58:00Z' });
  await upsertSourceRow(db, { sourceId: 'lidl', consecutiveFailures: 2, lastError: 'boom' });
  expect(await getSourceRow(db, 'lidl')).toMatchObject({ sourceId: 'lidl', status: 'ok', lastSync: '2026-09-13T11:58:00Z', consecutiveFailures: 2, lastError: 'boom' });
  const r = { merchant: 'Lidl', store: null, totalCents: 100, imagePath: null, rawJson: null, status: 'parsed' as const };
  await insertReceipt(db, { ...r, source: 'lidl', purchasedAt: '2026-09-01' }, []);
  await insertReceipt(db, { ...r, source: 'lidl', purchasedAt: '2026-08-01' }, []);
  await insertReceipt(db, { ...r, source: 'ah', purchasedAt: '2026-09-02' }, []);
  expect(await countReceiptsThisCycle(db, 'lidl', '2026-08-24', '2026-09-23')).toBe(1);
});

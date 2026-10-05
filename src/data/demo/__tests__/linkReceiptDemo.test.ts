import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '../seed';
import { listUnlinkedAround, listUnlinkedReceipts } from '@/data/repos/receipts';
import { LINK_RECEIPT_DEMO_DAY } from '@/components/sheets/LinkReceipt';

// The prototype's Link receipt sheet shows two rows around 24 Aug (Jumbo, Lidl); the demo's unlinked bol.com order (11 Sep) is outside that window.
test('the demo window of the Link receipt sheet lists exactly Jumbo and Lidl, though bol.com is also unlinked', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  expect((await listUnlinkedReceipts(db)).map((r) => r.merchant)).toContain('bol.com');
  expect((await listUnlinkedAround(db, LINK_RECEIPT_DEMO_DAY, 3)).map((r) => r.merchant).sort()).toEqual(['Jumbo', 'Lidl']);
});

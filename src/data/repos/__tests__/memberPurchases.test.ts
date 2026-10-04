import fs from 'fs';
import path from 'path';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { purchases } from '@/data/schema';
import { getPurchaseByTransaction, insertPurchase, listMemberPurchases, listPendingPurchases, pendingPurchaseCents, type PurchaseInput } from '@/data/repos/purchases';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { loadCycleInputsMany } from '@/data/repos/cycleBatch';
import { flagStalePurchases, rematchPurchases } from '@/integrations/mail/match';
import { buildLedgers, unlinkedTotals } from '@/services/stores/purchases';
import { purchaseAdapter } from '@/sharing/adapters/purchase';

const NOW = new Date('2026-10-04T10:00:00.000Z');
const cycle = { start: '2026-09-24', end: '2026-10-23', days: 30, elapsed: 10, left: 20, nextPayday: '2026-10-24' };
const own: PurchaseInput = { source: 'mail', merchant: 'Lidl', merchantKey: 'name:lidl', orderId: null, purchasedAt: '2026-10-01', totalCents: 1000, paymentMethod: 'ideal', categoryId: null, messageRef: null, rawJson: null, dedupeHash: 'own1', items: [] };

async function setup() {
  const { db } = makeTestDb();
  const ownId = await insertPurchase(db, own, NOW);
  const member = await purchaseAdapter.apply(db, 'm1', { merchant: 'Lidl', purchasedAt: '2026-10-01', totalCents: 2345 }, { author: 'p', now: NOW });
  return { db, ownId, memberId: member.localId };
}

test('Review Focus 4: a member purchase is in no money read, match or ledger', async () => {
  const { db, ownId, memberId } = await setup();
  expect((await listPendingPurchases(db)).map((p) => p.id)).toEqual([ownId]);
  expect(await pendingPurchaseCents(db, cycle.start, cycle.end)).toBe(1000);
  expect((await loadCycleInputs(db, cycle)).pendingPurchasesCents).toBe(1000);
  expect((await loadCycleInputsMany(db, [cycle]))[0].pendingPurchasesCents).toBe(1000);
  expect((await listMemberPurchases(db)).map((p) => p.id)).toEqual([memberId]);
  await db.update(purchases).set({ transactionId: 77 }).where(eq(purchases.id, memberId));
  expect(await getPurchaseByTransaction(db, 77)).toBeNull();
  await db.update(purchases).set({ transactionId: null }).where(eq(purchases.id, memberId));

  await rematchPurchases(db);
  expect((await db.select().from(purchases).where(eq(purchases.id, memberId)))[0]).toMatchObject({ transactionId: null, status: 'pending' });
  expect(await flagStalePurchases(db, new Date('2027-01-01T00:00:00Z'))).toBe(1); // the own one only
  expect((await db.select().from(purchases).where(eq(purchases.id, memberId)))[0].status).toBe('pending');

  const ledgerIds = [...(await buildLedgers(db)).values()].flatMap((l) => l.purchases).filter((p) => p.open.kind === 'purchase').map((p) => p.open.id);
  expect(ledgerIds).not.toContain(memberId);
  const totals = await unlinkedTotals(db, { cycle, year: { from: '2026-01-01', to: '2026-12-31' } });
  expect(totals.reduce((a, t) => a + t.allCents, 0)).toBeLessThanOrEqual(1000);
});

// The reads that cannot be driven without a full app (AI batches, the settings screen, the sync post-process) are checked by
// source: every select of the purchases table in these files filters on ownPurchases.
test.each(['src/services/stores/storeAi.ts', 'src/hooks/useSettingsData.ts', 'src/services/sync/postProcess.ts', 'src/services/stores/purchases.ts', 'src/integrations/mail/match.ts'])('%s reads purchases through ownPurchases only', (file) => {
  const src = fs.readFileSync(path.join(__dirname, '../../../..', file), 'utf8');
  const lines = src.split(/\r?\n/);
  const reads = lines.map((l, i) => [l, i] as const).filter(([l]) => /\.from\(purchases\)|from purchases\b/.test(l) && !/\.update\(/.test(l));
  expect(reads.length).toBeGreaterThan(0);
  for (const [, i] of reads) expect(lines.slice(i, i + 2).join(' ')).toMatch(/ownPurchases|origin = 'own'|and\(live,/); // the where may sit on the next line
});

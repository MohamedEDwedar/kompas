import { eq } from 'drizzle-orm';
import { categoryIdByKey } from '@/data/repos/categories';
import { addLiability, listLiabilities } from '@/data/repos/liabilities';
import { upsertRule } from '@/data/repos/rules';
import { setSetting } from '@/data/repos/settings';
import { liabilities, liabilityPurchases } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { log } from '@/lib/log';
import { freezeClock, klarna, mailWorld, NOW, orderMail, refundMail } from '@/test-utils/mailFixture';
import { OUTSTANDING_MARKER } from '../repairOutstanding';
import { runRepairs } from '../repairs';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

// An earlier version gave the payment of a refunded order to the order still open: € 0 owed instead of € 50.
test('what is owed is worked out once again; a balance the owner typed stays', async () => {
  const t = await mailWorld();
  await setSetting(t.db, OUTSTANDING_MARKER, 'done'); // the earlier version did its own repair; run here it would hide what this one does
  await upsertRule(t.db, { merchantKey: 'name:KLARNA', displayName: 'Klarna', categoryId: (await categoryIdByKey(t.db, CATEGORY_KEY.outstanding))!, confidence: 1, source: 'seed' });
  const typed = await addLiability(t.db, { label: 'Riverty', balanceCents: 30000, instalmentCents: null, dueDay: null });
  await t.sync([{ day: '2026-10-31', cents: -10000, name: 'Klarna' }], [
    orderMail({ ...klarna(), id: 'a', order_id: 'A-1001', day: '2026-10-01' }), orderMail({ ...klarna(), id: 'b', order_id: 'B-1002', merchant: 'Elders', total_cents: 5000 }), refundMail({ number: 'A-1001' }),
  ]);
  await t.db.update(liabilityPurchases).set({ remainingCents: 0 });
  await t.db.update(liabilities).set({ currentBalanceCents: 0 }).where(eq(liabilities.provider, 'klarna'));
  const before = (await t.db.select().from(liabilities).where(eq(liabilities.id, typed)))[0];

  const info = jest.spyOn(log, 'info');
  expect(await runRepairs(t.db, NOW)).toMatchObject({ plan: true });
  // Why Outstanding rose can be looked up later: the liability is in the log, by id only.
  const [klarnaId] = (await t.db.select().from(liabilities).where(eq(liabilities.provider, 'klarna'))).map((l) => l.id);
  expect(info.mock.calls.filter(([m]) => m.startsWith('repair.outstanding'))).toEqual([['repair.outstanding worked out again', { liability: klarnaId }]]);
  info.mockRestore();
  expect((await listLiabilities(t.db, NOW)).map((l) => [l.provider, l.currentBalanceCents, l.balanceSource]).sort()).toEqual([['klarna', 5000, 'derived'], ['riverty', 30000, 'owner']]);
  expect((await t.db.select().from(liabilities).where(eq(liabilities.id, typed)))[0]).toEqual(before);
  expect((await t.db.select().from(liabilityPurchases)).map((p) => p.remainingCents)).toEqual([5000]);
  expect(await runRepairs(t.db, NOW)).toEqual({ receipts: 0, rekeyed: 0 });
});

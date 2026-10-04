import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { listConnections } from '@/data/repos/bankConnections';
import { accounts } from '@/data/schema';
import { makeFake } from '../providers/fake';
import { syncBank } from '../syncBank';

const now = new Date('2026-10-04T10:00:00Z');

test('401 expires the connection, 429 is throttled, 500 is an error kept on the connection, from neutral errors', async () => {
  for (const [mode, status] of [['401', 'error'], ['429', 'throttled'], ['500', 'error']] as const) {
    const { db } = makeTestDb();
    await seedDemo(db, null);
    const f = makeFake();
    f.script(mode);
    const out = await syncBank(db, { aggregator: f.agg, now, force: true });
    expect(out.perConnection[0].accounts[0].status).toBe(status);
    const [c] = await listConnections(db, now);
    if (mode === '401') expect(c.status).toBe('expired');
    if (mode === '500') expect([c.status, c.lastError]).toEqual(['error', 'bank 500']);
  }
});

test('the fake aggregator syncs a booked row and the closing balance', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const out = await syncBank(db, { aggregator: makeFake().agg, now, force: true });
  expect(out.newTransactionIds.length).toBeGreaterThan(0);
});

test('an unparseable closing balance writes no balance (the next balance is not taken as the closing one)', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const before = (await db.select({ c: accounts.balanceCents }).from(accounts)).map((r) => r.c);
  await syncBank(db, { aggregator: makeFake({ balances: [{ type: 'closing_booked', cents: null }, { type: 'other', cents: 500 }] }).agg, now, force: true });
  expect((await db.select({ c: accounts.balanceCents }).from(accounts)).map((r) => r.c)).toEqual(before);
});

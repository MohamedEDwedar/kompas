import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { applyMigration, dbAt } from '@/data/__tests__/migrateTo';
import { seedTaxonomy } from '@/data/seed';
import { accounts, alerts, commitments, transactions } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { setSetting } from '@/data/repos/settings';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { buildAlertContext } from '../context';
import { evaluate } from '../evaluate';
import { runRules } from '../rules';

// Clarity C6: what the app may say about a yearly or quarterly fixed cost. A wrong "did not come through. Cancelled?" ends the cost on Yes,
// so a cost no bank payment can be matched to (converted from a provision, or seeded) is never asked about, also after the owner edited it (ruling F-2).
const at = (day: string) => new Date(`${day}T10:00:00+02:00`);
type Cost = Partial<typeof commitments.$inferInsert>;

// Due 5 October unless told otherwise; no money on the account, and bank data up to 10 October.
async function withCost(over: Cost) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const categoryId = (await categoryIdByKey(db, CATEGORY_KEY.other))!;
  const [{ id: accountId }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening', balanceCents: 0, createdAt: 't' }).returning({ id: accounts.id });
  const debit = (day: string, commitmentId: number | null) => db.insert(transactions).values({ accountId, bookingDate: day, amountCents: -500, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:shop', commitmentId, source: 'camt', dedupeHash: day, needsReview: 0, createdAt: 't' });
  await debit('2026-10-10', null);
  await db.insert(commitments).values({ id: 7, label: 'Fietsfonds', amountCents: 40000, cadence: 'yearly', dueDay: 5, dueMonth: 10, categoryId, confirmed: 1, active: 1, ...over });
  const drafts = async (day: string) => runRules(await buildAlertContext(db, at(day), { newTransactionIds: [] })).filter((d) => d.dedupeKey.includes('7:2026-10-05'));
  return { db, debit, drafts, kinds: async (day: string) => (await drafts(day)).map((d) => d.kind) };
}

const DUE = 'commitment_due', RISK = 'commitment_risk', MISSING = 'commitment_missing', SOON = 'calendar_upcoming';
const BANK = { merchantKey: 'name:FIETSFONDS', detectedJson: '{"seen":3}' };
test.each<[string, Cost, string[], string[], string[]]>([
  // the cost, its row, then the alerts 30 days before, 2 days before and 5 days after its day
  ['a converted provision', { merchantKey: 'provision:3', detectedJson: '{"origin":"provision"}' }, [SOON], [SOON], []],
  ['a seeded yearly cost', { merchantKey: 'calendar:vakantie', detectedJson: '{"origin":"calendar"}' }, [SOON], [SOON], []],
  ['a converted one the owner edited', { merchantKey: 'provision:3', detectedJson: '{"origin":"provision","edited":true}' }, [SOON], [SOON], []],
  ['a seeded one the owner made quarterly', { cadence: 'quarterly', merchantKey: 'calendar:vakantie', detectedJson: '{"origin":"calendar","edited":true}' }, [], [], []],
  ['a converted one for which the owner sets nothing aside', { reserveCents: 0, merchantKey: 'provision:3', detectedJson: '{"origin":"provision","edited":true}' }, [SOON], [DUE, RISK, SOON], []],
  ['a detected yearly cost', BANK, [SOON], [DUE, RISK, SOON], [MISSING]],
  ['a yearly cost typed by the owner', {}, [SOON], [DUE, RISK, SOON], []],
  ['a detected quarterly cost', { ...BANK, cadence: 'quarterly', dueMonth: 1 }, [], [DUE, RISK], [MISSING]],
  ['a detected yearly cost without a month', { ...BANK, dueMonth: null }, [], [], []],
  ['a detected quarterly cost without a month', { ...BANK, cadence: 'quarterly', dueMonth: null }, [], [], []],
  ['a yearly contract that ended before its day', { ...BANK, endDate: '2026-10-01' }, [], [], []],
  ['a yearly cost whose amount is not known', { amountCents: 0, amountUnknown: 1 }, [], [DUE], []],
])('%s', async (_name, over, before, close, after) => {
  const { kinds } = await withCost(over);
  expect([await kinds('2026-09-05'), await kinds('2026-10-03'), await kinds('2026-10-10')]).toEqual([before, close, after]);
});

test('the 30-day notice names the cost and its day, opens the cost, and starts 30 days ahead', async () => {
  const { drafts, kinds } = await withCost({ merchantKey: 'provision:3', detectedJson: '{"origin":"provision"}' });
  expect(await kinds('2026-09-04')).toEqual([]);
  expect(await drafts('2026-09-05')).toEqual([expect.objectContaining({
    dedupeKey: 'calendar_upcoming:c7:2026-10-05', route: '/plan/fixed/7', severity: 'info', payload: expect.objectContaining({ label: 'Fietsfonds', amountCents: 40000, date: '2026-10-05' }),
  })]);
});

test('a yearly cost paid a few days early gets no notice about the bill it paid', async () => {
  const { debit, kinds } = await withCost(BANK);
  await debit('2026-10-01', 7);
  expect(await kinds('2026-10-03')).toEqual([]);
});

test('the notice of a calendar event stays the notice of the fixed cost it became: 0045 and the rule use one key', async () => {
  const { raw, db } = dbAt(44);
  await seedTaxonomy(db);
  raw.exec(`insert into provisions (id, label, annual_amount_cents, monthly_set_aside_cents, next_due, category_id, kind, active) values (1, 'Vakantie', 120000, 10000, '2026-10-01', (select id from categories where key = 'sparen'), 'kosten', 1);
    insert into calendar_events (id, label, month, kind, typical_amount_cents, provision_id, seeded) values (4, 'Vakantie', 10, 'cost', 120000, 1, 1);
    insert into alerts (kind, dedupe_key, payload_json, severity, created_at) values ('calendar_upcoming', 'calendar_upcoming:4:2026-10-01', '{}', 'info', '2026-09-01T08:00:00.000Z');`);
  applyMigration(raw, 45);
  await evaluate(db, await buildAlertContext(db, at('2026-09-10'), { newTransactionIds: [] }));
  expect(await db.select().from(alerts).where(eq(alerts.kind, 'calendar_upcoming'))).toHaveLength(1);
});

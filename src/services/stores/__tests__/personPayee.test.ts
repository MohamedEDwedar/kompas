import { eq } from 'drizzle-orm';
import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount, type NewTransaction } from '@/data/repos/import';
import { listCandidates } from '@/data/repos/candidates';
import { cycleLeaks } from '@/data/repos/leaks';
import { setSetting } from '@/data/repos/settings';
import { categories } from '@/data/schema';
import { cycleContaining } from '@/engine/cycle';
import { monthly } from '@/test-utils/recurringSeries';
import { detectRecurringCandidates } from '@/services/sync/steps/detectRecurring';
import { payeeTypeSettingKey, personPayeeKeys } from '../queries';

// M2 (Jev everywhere, spec §3): Winkels keeps the classifier's payee type for every `iban:` key (payeeTypeOf). A key it
// is sure (act, ≥ 0.80) is a private person's is not a leak and not a fixed cost: money sent to a friend or a
// housemate is neither. Nothing is asked here — the stored answer is read. Without one (no key ever), as today.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : null) }));
beforeEach(() => { mockKey = 'ts-key'; });

const now = new Date('2026-09-28T12:00:00+02:00');
const PERSON = 'iban:NL11INGB0001234567';

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const [overig] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'overig'));
  // Eight small transfers to a person this month (a leak by today's rule), and a monthly € 45 to the same person.
  const small = Array.from({ length: 8 }, (_, i) => ({ merchantKey: PERSON, displayName: 'J. de Vries', bookingDate: `2026-09-${String(10 + i).padStart(2, '0')}`, amountCents: -600, categoryId: overig.id }));
  const rent = monthly('iban:NL22RABO0007654321', 4500, 1, 6).map((t) => ({ ...t, displayName: 'S. de Boer' }));
  const rows: NewTransaction[] = [...small, ...rent].map((t, i) => ({
    accountId, bookingDate: t.bookingDate, valueDate: t.bookingDate, amountCents: t.amountCents, currency: 'EUR', counterpartyName: t.displayName, counterpartyIban: null, categoryId: t.categoryId,
    descriptionRaw: `Overboeking ${t.displayName}`, merchantKey: t.merchantKey, displayName: t.displayName, source: 'camt', externalRef: null, dedupeHash: `h${i}`, needsReview: 0, createdAt: '2026-09-28T00:00:00.000Z',
  }));
  await insertTransactions(db, rows);
  return db;
}
type Db = Awaited<ReturnType<typeof setup>>;
const typed = (db: Db, key: string, type: string, confidence: number) => setSetting(db, payeeTypeSettingKey(key), { type, confidence });
const leakKeys = async (db: Db) => (await cycleLeaks(db, cycleContaining(1, '2026-09-28'))).map((l) => l.id);
const proposed = async (db: Db) => (await listCandidates(db, false)).filter((c) => c.kind === 'commitment').map((c) => c.name);

test('personPayeeKeys: the iban keys typed person at act, from the stored answers', async () => {
  const db = await setup();
  await typed(db, PERSON, 'person', 0.8);
  await typed(db, 'iban:NL22RABO0007654321', 'person', 0.79);
  await typed(db, 'iban:NL33ABNA0000000033', 'bill', 0.95);
  expect([...await personPayeeKeys(db)]).toEqual([PERSON]);
});

test.each([
  [null, true],
  [0.79, true],
  [0.8, false],
] as const)('leaks: a person at %s → still a leak %s', async (confidence, leak) => {
  const db = await setup();
  if (confidence != null) await typed(db, PERSON, 'person', confidence);
  expect((await leakKeys(db)).includes(PERSON)).toBe(leak);
});

test('leaks: a shop typed at act stays a leak', async () => {
  const db = await setup();
  await typed(db, PERSON, 'shop', 0.95);
  expect(await leakKeys(db)).toContain(PERSON);
});

test.each([
  [null, true],
  [0.79, true],
  [0.8, false],
] as const)('recurring: a monthly transfer to a person at %s → proposed as a fixed cost %s', async (confidence, shown) => {
  const db = await setup();
  if (confidence != null) await typed(db, 'iban:NL22RABO0007654321', 'person', confidence);
  await detectRecurringCandidates(db, now);
  expect((await proposed(db)).includes('S. de Boer')).toBe(shown);
});

test('recurring: a candidate proposed before the answer is withdrawn once the person is known', async () => {
  const db = await setup();
  await detectRecurringCandidates(db, now);
  expect(await proposed(db)).toContain('S. de Boer');
  await typed(db, 'iban:NL22RABO0007654321', 'person', 0.9);
  await detectRecurringCandidates(db, now);
  expect(await proposed(db)).not.toContain('S. de Boer');
});

test('without a key and without a stored answer: today\'s leaks and candidates', async () => {
  mockKey = null;
  const db = await setup();
  expect(await leakKeys(db)).toContain(PERSON);
  await detectRecurringCandidates(db, now);
  expect(await proposed(db)).toContain('S. de Boer');
});

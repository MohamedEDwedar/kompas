import { eq } from 'drizzle-orm';
import { categories, commitments, transactions } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { alertCopy } from '@/services/alerts/copy';
import type { NoDebt, Paid } from '../debt';
import { canShare, isShared, setShared, type ShareTarget } from '../shareTarget';
import { bankRow, on, twoPhones } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });
let mockRule: (p: Paid) => NoDebt | null = () => null;
jest.mock('../debt', () => ({ noDebtRule: async () => (p: Paid) => mockRule(p) }));
beforeEach(() => { mockRule = () => null; });

// What a joint account pays is nobody's debt. One function says so (sharing/debt.ts), and the switch asks it; the real account, and the statements that go by the same rule, are in joint.test.ts. "Me" is a (Sam), b is Sara.
const at = (d: string) => new Date(`${d}T10:00:00Z`);
const tx = (id: number): ShareTarget => ({ kind: 'transaction', id });
const { household, groceries } = CATEGORY_KEY;

test('a payment and a cost of the joint account have no switch, and the page learns why', async () => {
  const t = await twoPhones();
  const id = await bankRow(t.a, { day: '2026-10-03', cents: -5000, category: groceries });
  expect(await on(t.a, () => canShare(t.a.db, tx(id)))).toBe(true);
  mockRule = () => 'joint';
  expect(await on(t.a, () => canShare(t.a.db, tx(id)))).toBe('joint');
  await expect(on(t.a, () => setShared(t.a.db, tx(id), true, {}, at('2026-10-04')))).rejects.toThrow('joint');
});

test('a cost that turns out to be the joint account\'s and is switched off gives its payment no split back', async () => {
  const t = await twoPhones();
  const id = await bankRow(t.a, { day: '2026-10-04', cents: -6000, category: household });
  await on(t.a, () => setShared(t.a.db, tx(id), true, {}, at('2026-10-04')));
  const categoryId = (await t.a.db.select().from(categories).where(eq(categories.key, household)))[0].id;
  const [c] = await t.a.db.insert(commitments).values({ label: 'Cleaning', amountCents: 6000, cadence: 'monthly', dueDay: 4, categoryId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  await t.a.db.update(transactions).set({ commitmentId: c.id }).where(eq(transactions.id, id));
  await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id: c.id }, true, {}, at('2026-10-04')));
  mockRule = (p) => ('commitmentId' in p ? 'joint' : null);
  await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id: c.id }, false, {}, at('2026-10-04')));
  expect(await on(t.a, () => isShared(t.a.db, tx(id)))).toBe(false);
});

test('the line about a sharing that ended says why', () => {
  const body = (reason?: string) => alertCopy('share_ended', { label: 'Rent', cadence: 'monthly', ...(reason && { reason }) }, 'en').body;
  expect([body(), body('joint')]).toEqual(['It was not paid for two months.', 'Paid from the joint account']);
});

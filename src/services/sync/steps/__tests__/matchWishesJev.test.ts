import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { addWish, listWishes } from '@/data/repos/wishlist';
import { getSetting } from '@/data/repos/settings';
import { llmCalls } from '@/data/schema';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { NAME_WITHHELD } from '@/integrations/ai/classifyQuestions';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { matchWishes } from '../matchWishes';

// M5 (Jev everywhere, spec §3): a debit that passes a wish's amount (2 %) and date filters but shares no word with it
// is asked about: "could this payment be the purchase of this wish?" (yes/no); ≥ 0.80 links. The shared-word rule
// stays the fast path. Without a key, or when Jev fails, today's rule alone.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : null) }));
beforeEach(() => { mockKey = 'ts-key'; });

const now = new Date('2026-09-14T10:00:00+02:00');
const parked = new Date('2026-09-06T10:00:00+02:00');

async function setup(rows: { key: string; name: string; desc: string; cents: number }[]) {
  const { db } = makeTestDb();
  const nike = await addWish(db, { label: 'Nike Air Max', amountCents: 12995 }, parked);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, rows.map((r, i) => ({ accountId: acc, bookingDate: '2026-09-13', amountCents: r.cents, currency: 'EUR', descriptionRaw: r.desc, merchantKey: r.key, displayName: r.name, source: 'camt' as const, dedupeHash: `h${i}`, needsReview: 0, createdAt: 't' })));
  return { db, nike, inserted };
}
const ZALANDO = { key: 'name:ZALANDO', name: 'Zalando', desc: 'iDEAL Zalando SE bestelling 10442', cents: -12995 };
const yes = (yes: number): Pick => (id) => (/^w\d+$/.test(id) ? { yes } : undefined);
const status = async (db: Awaited<ReturnType<typeof setup>>['db'], id: number) => (await listWishes(db)).find((w) => w.id === id)!;

test('"Nike Air Max" ↔ a Zalando debit is matched by Jev', async () => {
  const { db, nike, inserted } = await setup([ZALANDO]);
  const sent: any[] = [];
  expect(await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(yes(0.9), sent) })).toBe(1);
  expect(await status(db, nike)).toMatchObject({ status: 'bought', transactionId: inserted[0] });
  expect(sent[0].state.w0).toEqual({ payment: { payee: 'Zalando', description: 'iDEAL Zalando SE bestelling 10442', amount: 129.95, date: '2026-09-13' }, wish: { label: 'Nike Air Max', amount: 129.95, parkedOn: '2026-09-06' } });
  expect(sent[0].questions.w0.kind).toBe('yesno');
  expect((await db.select().from(llmCalls)).map((c) => [c.task, c.promptVersion])).toEqual([['wishMatch', 'wishMatch.jev@v1']]);
  expect(CLASSIFIER_TASKS).toContain('wishMatch');
});

test.each([
  [0.8, 'bought'],
  [0.79, 'parked'],
  [0.5, 'parked'],
  [0.49, 'parked'],
] as const)('band edge %s → %s', async (y, s) => {
  const { db, nike, inserted } = await setup([ZALANDO]);
  await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(yes(y), []) });
  expect((await status(db, nike)).status).toBe(s);
});

test('a shared word stays the fast path: no Jev call', async () => {
  const { db, nike, inserted } = await setup([{ key: 'name:NIKE STORE', name: 'Nike Store', desc: 'BEA Nike Store', cents: -12995 }]);
  const sent: any[] = [];
  expect(await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(yes(0.05), sent) })).toBe(1);
  expect(sent).toEqual([]);
  expect((await status(db, nike)).status).toBe('bought');
});

test('only pairs that pass the amount and date filters are asked; the likelier wish wins', async () => {
  const { db, nike, inserted } = await setup([ZALANDO, { key: 'name:HEMA', name: 'HEMA', desc: 'BEA HEMA', cents: -500 }]);
  const lamp = await addWish(db, { label: 'Staande lamp', amountCents: 13000 }, parked);
  const pick: Pick = (id, _q, state) => (state[id]?.wish?.label === 'Staande lamp' ? { yes: 0.82 } : { yes: 0.93 });
  const sent: any[] = [];
  expect(await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(pick, sent) })).toBe(1);
  expect(Object.values<any>(sent[0].state).map((s) => [s.payment.payee, s.wish.label])).toEqual([['Zalando', 'Nike Air Max'], ['Zalando', 'Staande lamp']]);
  expect((await status(db, nike)).status).toBe('bought');
  expect((await status(db, lamp)).status).toBe('parked');
});

test('a private payee is withheld: no name, no IBAN in the request', async () => {
  const { db, inserted } = await setup([{ key: 'iban:NL11INGB0001234567', name: 'Jan de Vries', desc: 'SEPA Overboeking IBAN: NL11INGB0001234567 Naam: Jan de Vries Omschrijving: Air Max maat 43', cents: -12995 }]);
  const sent: any[] = [];
  await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(yes(0.9), sent) });
  expect(JSON.stringify(sent)).not.toMatch(/Jan|Vries|NL11INGB|iban:/);
  expect(sent[0].state.w0.payment.payee).toBe(NAME_WITHHELD);
});

describe('without Jev: today\'s rule', () => {
  test('no key: the Zalando debit leaves the wish parked, nothing sent', async () => {
    mockKey = null;
    const { db, nike, inserted } = await setup([ZALANDO]);
    const never = (async () => { throw new Error('Jev must not be called'); }) as unknown as typeof fetch;
    expect(await matchWishes(db, inserted, now, { fetchImpl: never })).toBe(0);
    expect((await status(db, nike)).status).toBe('parked');
    expect(await db.select().from(llmCalls)).toEqual([]);
  });

  test.each(['network', 401] as const)('Jev %s: the wish stays parked', async (failure) => {
    const { db, nike, inserted } = await setup([ZALANDO]);
    const f = failingClassifierFetch(failure === 'network' ? 'network' : 'auth');
    expect(await matchWishes(db, inserted, now, { fetchImpl: f })).toBe(0);
    expect((await status(db, nike)).status).toBe('parked');
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
  });
});

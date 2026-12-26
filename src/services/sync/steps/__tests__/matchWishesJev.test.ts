import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { addWish, listWishes } from '@/data/repos/wishlist';
import { getSetting } from '@/data/repos/settings';
import { alerts, llmCalls } from '@/data/schema';
import { answerQuestion } from '@/services/alerts/answers';
import { alertCopy } from '@/services/alerts/copy';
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
const ZALANDO = { key: 'name:ZALANDO', name: 'Zalando', desc: 'ECOM, Betaalpas   ZALANDO SE,PAS1   NR:10442, 13.09.26/10:00', cents: -12995 };
const yes = (yes: number): Pick => (id) => (/^w\d+$/.test(id) ? { yes } : undefined);
const status = async (db: Awaited<ReturnType<typeof setup>>['db'], id: number) => (await listWishes(db)).find((w) => w.id === id)!;

test('"Nike Air Max" ↔ a Zalando debit is matched by Jev', async () => {
  const { db, nike, inserted } = await setup([ZALANDO]);
  const sent: any[] = [];
  expect(await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(yes(0.9), sent) })).toBe(1);
  expect(await status(db, nike)).toMatchObject({ status: 'bought', transactionId: inserted[0] });
  expect(sent[0].state.w0).toEqual({ payment: { payee: 'Zalando', description: 'ECOM, Betaalpas ZALANDO SE,PAS1 NR:10442, 13.09.26/10:00', amount: 129.95, date: '2026-09-13' }, wish: { label: 'Nike Air Max', amount: 129.95, parkedOn: '2026-09-06' } });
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

// The ask band asks the owner in the Inbox (wish_match_question, once per wish and payment): Yes marks the wish bought
// with that payment; No is kept and the pair is never asked again.
describe('M5: the Inbox question', () => {
  const questionsOf = async (db: Awaited<ReturnType<typeof setup>>['db']) => (await db.select().from(alerts)).filter((a) => a.kind === 'wish_match_question');

  test('0.6: the wish stays parked; a question names the payee and the wish as written', async () => {
    const { db, nike, inserted } = await setup([ZALANDO]);
    expect(await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(yes(0.6), []) })).toBe(0);
    expect((await status(db, nike)).status).toBe('parked');
    const [q] = await questionsOf(db);
    expect(q).toMatchObject({ dedupeKey: `wish_match_question:${nike}:${inserted[0]}`, severity: 'info', scheduledFor: null });
    expect(JSON.parse(q.payloadJson)).toMatchObject({ wishId: nike, transactionId: inserted[0], payee: 'Zalando', wish: 'Nike Air Max' });
    expect(alertCopy('wish_match_question', JSON.parse(q.payloadJson), 'en')).toEqual({ title: 'Is this payment to Zalando your Nike Air Max?', body: 'If so, the wish is marked as bought.', action: null });
    expect(alertCopy('wish_match_question', { ...JSON.parse(q.payloadJson), bought: true }, 'en').body).toBe('If so, it no longer counts twice.'); // the owner marked it already (C7, C-63)
  });

  test('only the likeliest wish in the ask band is asked about', async () => {
    const { db, nike, inserted } = await setup([ZALANDO]);
    await addWish(db, { label: 'Staande lamp', amountCents: 13000 }, parked);
    const pick: Pick = (id, _q, state) => (state[id]?.wish?.label === 'Staande lamp' ? { yes: 0.55 } : { yes: 0.7 });
    await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(pick, []) });
    expect((await questionsOf(db)).map((q) => JSON.parse(q.payloadJson).wishId)).toEqual([nike]);
  });

  test('Yes marks the wish bought with that payment', async () => {
    const { db, nike, inserted } = await setup([ZALANDO]);
    await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(yes(0.6), []) });
    const [q] = await questionsOf(db);
    await answerQuestion(db, q.id, true, now);
    expect(await status(db, nike)).toMatchObject({ status: 'bought', transactionId: inserted[0] });
    expect((await questionsOf(db))[0].acknowledgedAt).not.toBeNull();
  });

  test('No keeps the wish parked and the pair is never asked again', async () => {
    const { db, nike, inserted } = await setup([ZALANDO]);
    await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(yes(0.6), []) });
    const [q] = await questionsOf(db);
    await answerQuestion(db, q.id, false, now);
    expect((await status(db, nike)).status).toBe('parked');
    // The same payment seen again (a rescan): not linked at act either, and no new question.
    expect(await matchWishes(db, inserted, now, { fetchImpl: classifierFetch(yes(0.95), []) })).toBe(0);
    expect((await status(db, nike)).status).toBe('parked');
    expect(await questionsOf(db)).toHaveLength(1);
  });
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

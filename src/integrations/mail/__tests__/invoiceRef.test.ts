import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, commitments, settings } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { deleteCommitment } from '@/data/repos/planWrite';
import { setSetting } from '@/data/repos/settings';
import { answerQuestion } from '@/services/alerts/answers';
import { classifierFetch } from '@/test-utils/classifierFetch';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import type { Extraction } from '../extract';
import { applyInvoice } from '../match';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'k' }));

// C10: an invoice number the app has seen before updates the same fixed cost once, and never undoes an amount the owner set.
const inv = (total: number, ref: string | null): Extraction => ({ kind: 'invoice', merchant: 'Vattenfall', order_id: ref, purchased_at: '2026-10-01', total_cents: total, currency: 'EUR', payment_method: 'ideal', items: [], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 0.9 });
const now = new Date('2026-10-05T10:00:00Z');

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const cat = (await categoryIdByKey(db, CATEGORY_KEY.energy))!;
  const add = async (label: string, amountCents = 10000) => (await db.insert(commitments).values({ label, amountCents, cadence: 'monthly', dueDay: 1, categoryId: cat, merchantKey: `name:${label.toLowerCase()}`, confirmed: 1, active: 1 }).returning({ id: commitments.id }))[0].id;
  return { db, add };
}
async function energy() {
  const t = await setup();
  return { ...t, id: await t.add('Vattenfall') };
}
type Db = Awaited<ReturnType<typeof setup>>['db'];
const amount = async (db: Db, id: number) => (await db.select().from(commitments).where(eq(commitments.id, id)))[0].amountCents;
const byHand = (db: Db, id: number, amountCents: number) => db.update(commitments).set({ amountCents }).where(eq(commitments.id, id));
const send = (db: Db, total: number, ref: string | null) => applyInvoice(db, inv(total, ref), 'Vattenfall', now);

test('the same invoice again never undoes the amount the owner set by hand', async () => {
  const { db, id } = await energy();
  await send(db, 12000, 'F-1');
  expect(await amount(db, id)).toBe(12000);
  await byHand(db, id, 10000);
  await send(db, 12000, 'F-1');
  expect(await amount(db, id)).toBe(10000);
});

const rows = async (db: Db, kind: string) => (await db.select().from(alerts)).filter((a) => a.kind === kind);
const questions = (db: Db) => rows(db, 'invoice_match_question');
const open = async (db: Db) => (await questions(db)).filter((a) => !a.acknowledgedAt).map((a) => JSON.parse(a.payloadJson).toCents);
const stored = async (db: Db) => (await db.select().from(settings)).filter((s) => s.key.startsWith('invoice.ref:'));
const answer = async (db: Db, yes: boolean) => answerQuestion(db, (await questions(db)).find((a) => !a.acknowledgedAt)!.id, yes, now);

test('the same number with the same total does nothing at all', async () => {
  const { db, id } = await energy();
  await send(db, 12000, 'F-1');
  await byHand(db, id, 5000);
  const before = [await db.select().from(alerts), await stored(db)];
  await send(db, 12000, ' f-1 ');
  expect([await db.select().from(alerts), await stored(db)]).toEqual(before);
  expect(await amount(db, id)).toBe(5000);
});

test('a corrected invoice with the same number updates the same fixed cost, once more', async () => {
  const { db, id } = await energy();
  await send(db, 12000, 'F-1');
  await send(db, 11500, 'F-1');
  await send(db, 11500, 'F-1');
  expect(await amount(db, id)).toBe(11500);
  expect(await rows(db, 'commitment_amount_changed')).toHaveLength(2);
});

test('a correction keeps the amount the owner set, asks nothing and is not looked at again', async () => {
  const { db, id } = await energy();
  await send(db, 12000, 'F-1');
  await byHand(db, id, 10000);
  await send(db, 11500, 'F-1');
  await byHand(db, id, 12000);
  await send(db, 11500, 'F-1');
  expect(await amount(db, id)).toBe(12000);
  expect(await questions(db)).toHaveLength(0);
  expect((await stored(db)).map((s) => JSON.parse(s.value).cents)).toEqual([11500]);
});

test('a total within 2 % is remembered too: the owner\'s later amount stays', async () => {
  const { db, id } = await energy();
  await send(db, 10100, 'F-1');
  await byHand(db, id, 7000);
  await send(db, 10100, 'F-1');
  await send(db, 9000, 'F-1');
  expect(await amount(db, id)).toBe(7000);
});

test('a total that changed no fixed cost does nothing when it comes again', async () => {
  const { db, add } = await setup();
  const id = await add('Essent');
  await send(db, 10000, 'F-1');
  await byHand(db, id, 5000);
  await send(db, 10000, 'F-1');
  expect(await db.select().from(alerts)).toHaveLength(0);
  expect((await stored(db)).map((s) => JSON.parse(s.value).commitmentId)).toEqual([null]);
});

test('a new number is a new invoice, and no number or a redacted one behaves as before', async () => {
  const { db, id } = await energy();
  await send(db, 12000, 'F-1');
  await send(db, 13000, 'F-2');
  expect(await amount(db, id)).toBe(13000);
  for (const [total, ref] of [[14000, null], [15000, '[num]'], [16000, '[iban]'], [17000, 'onbekend']] as const) {
    await byHand(db, id, 10000);
    await send(db, total, ref);
    expect(await amount(db, id)).toBe(total);
  }
  expect(await stored(db)).toHaveLength(2);
});

test.each(['ended', 'deleted'])('a corrected invoice whose fixed cost the owner %s is not applied to another', async (how) => {
  const { db, id, add } = await energy();
  const other = await add('Vattenfall');
  await send(db, 12000, 'F-1');
  if (how === 'ended') await db.update(commitments).set({ active: 0 }).where(eq(commitments.id, id));
  else await deleteCommitment(db, id);
  await send(db, 11500, 'F-1');
  await send(db, 11500, 'F-1');
  expect(await amount(db, other)).toBe(10000);
  expect((await stored(db)).map((s) => JSON.parse(s.value).commitmentId)).toEqual([id]);
});

test('two costs at one supplier each keep their own number', async () => {
  const { db, add } = await setup();
  await setSetting(db, 'mailTriage', true);
  const gas = await add('Gas');
  const power = await add('Stroom');
  const pick = (id: number) => ({ classifierFetch: classifierFetch(() => ({ choice: `c${id}`, confidence: 0.95 }), []) });
  await applyInvoice(db, inv(12000, 'G-1'), 'Vattenfall', now, pick(gas));
  await applyInvoice(db, inv(8000, 'E-1'), 'Vattenfall', now, pick(power));
  // The corrections need no pick: the number names the cost.
  await send(db, 12500, 'G-1');
  await send(db, 8500, 'E-1');
  expect([await amount(db, gas), await amount(db, power)]).toEqual([12500, 8500]);
});

test('a much larger corrected total is asked, not applied; Yes settles it and a later correction applies', async () => {
  const { db, id } = await energy();
  await send(db, 12000, 'F-1');
  await send(db, 90000, 'F-1');
  await send(db, 90000, 'F-1');
  expect(await amount(db, id)).toBe(12000);
  expect(await open(db)).toEqual([90000]);
  await answer(db, true);
  await send(db, 80000, 'F-1');
  expect(await amount(db, id)).toBe(80000);
});

test('a correction replaces the open question', async () => {
  const { db, id } = await energy();
  await send(db, 90000, 'F-1');
  await send(db, 80000, 'F-1');
  expect(await open(db)).toEqual([80000]);
  await send(db, 11000, 'F-1'); // plausible, and the name is exact: applied, the question goes
  expect(await open(db)).toEqual([]);
  expect(await amount(db, id)).toBe(11000);
});

test('after a No for the number, a correction stays quiet', async () => {
  const { db, id } = await energy();
  await send(db, 90000, 'F-1');
  await answer(db, false);
  await send(db, 90000, 'F-1');
  await send(db, 11000, 'F-1');
  await send(db, 80000, 'F-1');
  expect(await questions(db)).toHaveLength(1);
  expect(await open(db)).toEqual([]);
  expect(await amount(db, id)).toBe(10000);
});

test('an unsure match stays a question when the invoice is corrected', async () => {
  const { db, add } = await setup();
  await setSetting(db, 'mailTriage', true);
  const id = await add('Energie');
  await applyInvoice(db, inv(12000, 'F-1'), 'Vattenfall', now, { classifierFetch: classifierFetch(() => ({ choice: `c${id}`, confidence: 0.6 }), []) });
  await send(db, 11500, 'F-1');
  expect(await open(db)).toEqual([11500]);
  expect(await amount(db, id)).toBe(10000);
  await answer(db, true);
  await send(db, 11000, 'F-1');
  expect(await amount(db, id)).toBe(11000);
});

test('an amount the owner set while the question is open stays, and the stale question goes', async () => {
  const { db, id } = await energy();
  await send(db, 90000, 'F-1');
  await byHand(db, id, 9000);
  await send(db, 80000, 'F-1');
  expect(await open(db)).toEqual([]);
  expect(await amount(db, id)).toBe(9000);
});

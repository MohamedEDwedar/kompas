import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { alerts, commitments, settings } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { deleteCommitment, saveCommitment, setCommitmentAmount } from '@/data/repos/planWrite';
import { setSetting } from '@/data/repos/settings';
import { answerQuestion } from '@/services/alerts/answers';
import { classifierFetch } from '@/test-utils/classifierFetch';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import * as clock from '@/lib/clock';
import type { Extraction } from '../extract';
import { applyInvoice } from '../match';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'k' }));

// C10: an invoice number the app has seen before updates the same fixed cost once, and never undoes an amount the owner set.
const inv = (total: number, ref: string | null, day = '2026-10-01'): Extraction => ({ kind: 'invoice', merchant: 'Vattenfall', order_id: ref, purchased_at: day, total_cents: total, currency: 'EUR', payment_method: 'ideal', items: [], bnpl: null, subscription: null, refund_of_order_id: null, confidence: 0.9 });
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
const send = (db: Db, total: number, ref: string | null, at: { day?: string; received?: string } = {}) => applyInvoice(db, inv(total, ref, at.day), 'Vattenfall', now, { receivedAt: at.received });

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
  await setSetting(db, 'mailTriage', true);
  const id = await add('Essent');
  await send(db, 10000, 'F-1');
  await byHand(db, id, 5000);
  const sent: unknown[] = [];
  await applyInvoice(db, inv(10000, 'F-1'), 'Vattenfall', now, { classifierFetch: classifierFetch(() => ({ choice: `c${id}`, confidence: 0.95 }), sent as never[]) });
  expect(sent).toHaveLength(0);
  expect(await amount(db, id)).toBe(5000);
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

// A supplier's customer number read as the invoice number comes back every month.
test('the same number a month later is another invoice, also after the owner set an amount', async () => {
  const { db, id } = await energy();
  await send(db, 10000, 'K-1');
  await byHand(db, id, 10500);
  await send(db, 12000, 'K-1', { day: '2026-11-01' });
  expect(await amount(db, id)).toBe(12000);
});

test('a No for a number does not silence the next month under the same number', async () => {
  const { db, id } = await energy();
  await send(db, 60000, 'K-1');
  await answer(db, false);
  await send(db, 11000, 'K-1', { day: '2026-11-01' });
  expect(await amount(db, id)).toBe(11000);
});

test('the billing period, not the invoice date, says which invoice it is', async () => {
  const { db, id } = await energy();
  const period = (total: number, from: string, day: string) => applyInvoice(db, { ...inv(total, 'K-1', day), subscription: { period_start: from, period_end: null } }, 'Vattenfall', now);
  await period(12000, '2026-10-01', '2026-10-01');
  await byHand(db, id, 9000);
  await period(11500, '2026-10-01', '2026-10-25'); // a correction of October
  expect(await amount(db, id)).toBe(9000);
  await period(11500, '2026-11-01', '2026-10-02'); // November
  expect(await amount(db, id)).toBe(11500);
});

// Mailboxes list newest first.
const oct = (d: string) => ({ received: `2026-10-${d}T08:00:00Z` });

test('an original read after its correction does not undo it', async () => {
  const { db, id } = await energy();
  await send(db, 11500, 'F-1', oct('10'));
  await send(db, 12000, 'F-1', oct('03'));
  expect(await amount(db, id)).toBe(11500);
});

test('monthly invoices read newest first end on the newest amount, said once', async () => {
  const { db, id } = await energy();
  for (const [total, day] of [[13000, '2026-10-01'], [12000, '2026-09-01'], [11000, '2026-08-01']] as const) await send(db, total, null, { day, received: `${day}T08:00:00Z` });
  expect(await amount(db, id)).toBe(13000);
  expect(await rows(db, 'commitment_amount_changed')).toHaveLength(1);
});

test('an older invoice asks nothing and leaves the open question', async () => {
  const { db } = await energy();
  await send(db, 90000, 'F-1', oct('10'));
  await send(db, 80000, 'F-1', oct('03'));
  await send(db, 70000, null, oct('02'));
  expect(await open(db)).toEqual([90000]);
});

test('a newest invoice that changes nothing still outranks an older one, and the owner\'s later amount stays', async () => {
  const { db, id } = await energy();
  await send(db, 10100, null, oct('10'));
  await send(db, 12000, null, oct('03'));
  expect(await amount(db, id)).toBe(10000);
  await byHand(db, id, 9000);
  await send(db, 13000, null, oct('04'));
  expect(await amount(db, id)).toBe(9000);
  await send(db, 13000, null, oct('11')); // a newer invoice applies as before
  expect(await amount(db, id)).toBe(13000);
});

test('each cost at one supplier has its own newest invoice', async () => {
  const { db, add } = await setup();
  await setSetting(db, 'mailTriage', true);
  const gas = await add('Gas');
  const power = await add('Stroom');
  const pick = (id: number, total: number, ref: string, at: { received: string }) => applyInvoice(db, inv(total, ref), 'Vattenfall', now, { receivedAt: at.received, classifierFetch: classifierFetch(() => ({ choice: `c${id}`, confidence: 0.95 }), []) });
  await pick(gas, 12000, 'G-1', oct('10'));
  await pick(power, 8000, 'E-1', oct('03'));
  expect([await amount(db, gas), await amount(db, power)]).toEqual([12000, 8000]);
});

test('deleting a fixed cost drops its newest invoice time', async () => {
  const { db, id } = await energy();
  await send(db, 12000, 'F-1', oct('10'));
  const times = async () => (await db.select().from(settings)).filter((s) => s.key.startsWith('invoice.newest:'));
  expect(await times()).toHaveLength(1);
  await deleteCommitment(db, id);
  expect(await times()).toHaveLength(0);
});

test('a total that flips back to one already asked is asked again', async () => {
  const { db } = await energy();
  for (const total of [90000, 80000, 90000]) await send(db, total, 'F-1');
  expect(await open(db)).toEqual([90000]);
});

// C10 final review: EUR 40 a month; 3 Oct an invoice of EUR 130 asks; 3 Nov one of EUR 42 is applied; Yes to the first on 20 Nov.
describe('a late Yes to an older invoice', () => {
  const nov = '2026-11-03T08:00:00Z';
  async function asked() {
    const { db, add } = await setup();
    const id = await add('Vattenfall', 4000);
    await send(db, 13000, null, oct('03'));
    expect(await open(db)).toEqual([13000]);
    return { db, id, q: (await questions(db))[0].id };
  }

  test('a newer invoice closes the question and its amount stays', async () => {
    const { db, id, q } = await asked();
    await send(db, 4200, null, { day: '2026-11-01', received: nov });
    expect(await open(db)).toEqual([]);
    await answerQuestion(db, q, true, new Date('2026-11-20T10:00:00Z'));
    expect(await amount(db, id)).toBe(4200);
    expect((await db.select().from(settings)).filter((s) => s.key.startsWith('question.no:'))).toEqual([]);
  });

  test('a newer invoice that agrees with the recorded amount closes it too', async () => {
    const { db } = await asked();
    await send(db, 4000, null, { day: '2026-11-01', received: nov });
    expect(await open(db)).toEqual([]);
  });

  test('a newer invoice that asks as well leaves one question, its own; the same mail read again keeps it', async () => {
    const { db } = await asked();
    for (let i = 0; i < 2; i++) {
      await send(db, 14000, null, { day: '2026-11-01', received: nov });
      expect(await open(db)).toEqual([14000]);
    }
  });

  test('Yes writes only while the amount is the one the question showed', async () => {
    const { db, id, q } = await asked();
    await byHand(db, id, 4500);
    await answerQuestion(db, q, true, now);
    expect(await amount(db, id)).toBe(4500);
    expect(await open(db)).toEqual([]);
  });
});

describe('an invoice older than the owner\'s own change', () => {
  const today = (iso: string) => jest.spyOn(clock, 'getClock').mockReturnValue(() => new Date(iso));
  afterEach(() => jest.restoreAllMocks());
  const change: [string, (db: Db, id: number, cents: number) => Promise<unknown>][] = [
    ['the edit sheet', async (db, id, amountCents) => saveCommitment(db, { id, label: 'Vattenfall', amountCents, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryId: (await categoryIdByKey(db, CATEGORY_KEY.energy))! })],
    ['Update amount', (db, id, cents) => setCommitmentAmount(db, id, cents, new Date('2026-10-20T10:00:00Z'))],
  ];
  test.each(change)('%s wins from a mail that arrived before it, not from a later one', async (_, set) => {
    const { db, id } = await energy();
    today('2026-10-20T10:00:00Z');
    await set(db, id, 11000);
    await send(db, 12000, null, oct('10')); // read only now: a mailbox connected later
    expect(await amount(db, id)).toBe(11000);
    await send(db, 12500, null, oct('21'));
    expect(await amount(db, id)).toBe(12500);
  });

  test('saving other fields does not count as a change of the amount', async () => {
    const { db, id } = await energy();
    today('2026-10-20T10:00:00Z');
    await change[0][1](db, id, 10000);
    await send(db, 12000, null, oct('10'));
    expect(await amount(db, id)).toBe(12000);
  });

  test('the owner\'s change closes the open invoice question it answers', async () => {
    const { db, id } = await energy();
    await send(db, 90000, null, oct('03'));
    await change[0][1](db, id, 11000);
    expect(await open(db)).toEqual([]);
  });
});

test.each([
  ['a doubtful one that agrees with the recorded amount', 4000, 0.6, [13000]],
  ['a sure one that agrees', 4000, 0.95, []],
  ['a doubtful one that asks itself', 5000, 0.6, [5000]],
])('a newer invoice closes the open question only when it is surely of this cost or asks: %s', async (_, total, confidence, left) => {
  const { db, add } = await setup();
  await setSetting(db, 'mailTriage', true);
  const id = await add('Vattenfall', 4000);
  await add('Gas', 9000);
  await send(db, 13000, null, oct('03'));
  expect(await open(db)).toEqual([13000]);
  await applyInvoice(db, { ...inv(total, null, '2026-11-01'), merchant: 'Essent' }, 'Essent', now, { receivedAt: '2026-11-03T08:00:00Z', classifierFetch: classifierFetch(() => ({ choice: `c${id}`, confidence }), []) });
  expect(await open(db)).toEqual(left);
  expect(await amount(db, id)).toBe(4000);
});

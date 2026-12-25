import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { accounts, incomeSources, settings, transactions } from '@/data/schema';
import { createHouseholdRow } from '@/sharing/repo';
import { setAccountInBudget } from '../bankConnections';
import { upsertAccount } from '../import';
import { askJoint, noJoint, setJoint } from '../joint';
import { getSetting, setSetting } from '../settings';

// The joint account (C8, J-1): the day it was marked, and whether it counts in Left to spend. In doubt it does not: what the owner puts on it is a cost of theirs.
const NOW = new Date('2026-10-09T10:00:00Z'), LATER = new Date('2026-12-09T10:00:00Z');
const OWN = 'NL00TEST0000000001', JOINT = 'NL00TEST0000000777', SECOND = 'NL00TEST0000000778';
const add = (db: Db, iban: string) => upsertAccount(db, { iban, provider: 'camt', currency: 'EUR' });
const of = async (db: Db, id: number) => { const [a] = await db.select().from(accounts).where(eq(accounts.id, id)); return [a.jointSince, a.inBudget]; };
/** The day it was marked, the day that ended, and whether it counts. */
const days = async (db: Db, id: number) => { const [a] = await db.select().from(accounts).where(eq(accounts.id, id)); return [a.jointSince, a.jointUntil, a.inBudget]; };
let n = 0;
/** An income the app found: `days` its credits on that account, from `payer`. */
async function income(db: Db, accountId: number, payer: string, o: { kind?: string; days?: string[]; active?: number } = {}): Promise<void> {
  const [{ id }] = await db.insert(incomeSources).values({ label: payer, amountCents: 200000, cadence: 'monthly', dayOfMonth: 24, confirmed: 1, active: o.active ?? 1, detectedJson: o.kind ? JSON.stringify({ kind: o.kind }) : null }).returning({ id: incomeSources.id });
  for (const day of o.days ?? ['2026-08-24', '2026-09-24']) {
    await db.insert(transactions).values({ accountId, bookingDate: day, amountCents: 200000, counterpartyName: payer, descriptionRaw: 'x', merchantKey: `name:${payer}`, source: 'camt', dedupeHash: `i${++n}`, createdAt: 't', incomeSourceId: id });
  }
}

test('marked: from that day, and it does not count when nothing is known of an income', async () => {
  const { db } = makeTestDb();
  const [own, joint] = [await add(db, OWN), await add(db, JOINT)];
  await setJoint(db, joint, true, NOW);
  expect([await of(db, joint), await of(db, own)]).toEqual([['2026-10-09', 0], [null, 1]]);
});

test('marked again later: the day stays, and so does what the owner chose', async () => {
  const { db } = makeTestDb();
  const joint = await add(db, JOINT);
  await setJoint(db, joint, true, NOW, { counts: true });
  await setJoint(db, joint, true, new Date('2026-11-09T10:00:00Z'));
  expect(await of(db, joint)).toEqual(['2026-10-09', 1]);
});

describe('it counts by itself only when a salary is seen on it and no regular income elsewhere', () => {
  const marked = async (fill: (db: Db, own: number, joint: number) => Promise<void>) => {
    const { db } = makeTestDb();
    const [own, joint] = [await add(db, OWN), await add(db, JOINT)];
    await fill(db, own, joint);
    await setJoint(db, joint, true, NOW);
    return (await of(db, joint))[1];
  };
  test('the salary of a firm comes in on it', async () => expect(await marked((db, _own, joint) => income(db, joint, 'Example Works B.V.'))).toBe(1));
  test('an employer without a legal form in the name, which the classifier knows for a salary', async () => expect(await marked((db, _own, joint) => income(db, joint, 'Gemeente Voorbeeld', { kind: 'salary' }))).toBe(1));
  test('what a person puts on it every month is no salary', async () => expect(await marked((db, _own, joint) => income(db, joint, 'S. Example'))).toBe(0));
  test('a salary on it and one on an own account', async () => expect(await marked(async (db, own, joint) => { await income(db, joint, 'Example Works B.V.'); await income(db, own, 'Other Works B.V.'); })).toBe(0));
  test('the salary moved from it to an own account: the newest credit says where it comes in', async () =>
    expect(await marked(async (db, own, joint) => { await income(db, joint, 'Example Works B.V.', { days: ['2026-08-24'] }); await db.insert(transactions).values({ accountId: own, bookingDate: '2026-09-24', amountCents: 200000, counterpartyName: 'Example Works B.V.', descriptionRaw: 'x', merchantKey: 'k', source: 'camt', dedupeHash: 'moved', createdAt: 't', incomeSourceId: 1 }); })).toBe(0));
  test('an income the owner switched off says nothing', async () => expect(await marked((db, _own, joint) => income(db, joint, 'Example Works B.V.', { active: 0 }))).toBe(0));
  test('my own salary was typed by hand and its bank is not in Kompas: that is one elsewhere (M-11)', async () =>
    expect(await marked(async (db, _own, joint) => { await income(db, joint, 'Example Works B.V.'); await income(db, joint, 'My salary', { days: [], kind: 'salary' }); })).toBe(0));
  test('a salary on an account that was joint until last week is one on an account of my own', async () => {
    const { db } = makeTestDb();
    const [first, second] = [await add(db, JOINT), await add(db, SECOND)];
    await income(db, first, 'Example Works B.V.');
    await income(db, second, 'Other Works B.V.');
    await setJoint(db, first, true, NOW);
    await setJoint(db, first, false, new Date('2026-12-02T10:00:00Z'));
    await setJoint(db, second, true, LATER);
    expect(await days(db, second)).toEqual(['2026-12-09', null, 0]);
  });
});

test('one switch for all joint accounts together, and not for a joint savings account or an own one', async () => {
  const { db } = makeTestDb();
  const [own, joint, second, savings] = [await add(db, OWN), await add(db, JOINT), await add(db, SECOND), await add(db, 'NL00TEST0000000779')];
  await db.update(accounts).set({ role: 'savings', inBudget: 0 }).where(eq(accounts.id, savings));
  for (const id of [joint, savings]) await setJoint(db, id, true, NOW);
  const all = async () => Promise.all([own, joint, second, savings].map(async (id) => (await of(db, id))[1]));
  expect(await all()).toEqual([1, 0, 1, 0]);
  await setAccountInBudget(db, joint, true);
  expect(await all()).toEqual([1, 1, 1, 0]);
  await setJoint(db, second, true, NOW); // the second one follows the first
  await setAccountInBudget(db, second, false);
  expect(await all()).toEqual([1, 0, 0, 0]);
  await setAccountInBudget(db, own, false);
  expect(await all()).toEqual([0, 0, 0, 0]);
  await setAccountInBudget(db, second, true);
  expect(await all()).toEqual([0, 1, 1, 0]);
});

test('no longer joint: an account of the owner alone, which counts', async () => {
  const { db } = makeTestDb();
  const [joint, savings] = [await add(db, JOINT), await add(db, SECOND)];
  await db.update(accounts).set({ role: 'savings', inBudget: 0 }).where(eq(accounts.id, savings));
  for (const id of [joint, savings]) await setJoint(db, id, true, NOW);
  for (const id of [joint, savings]) await setJoint(db, id, false, NOW);
  expect([await of(db, joint), await of(db, savings)]).toEqual([[null, 1], [null, 0]]);
});

describe('the mark goes off (J-14)', () => {
  test('from that day it is mine alone and counts; both days are kept, for what was joint stays joint', async () => {
    const { db } = makeTestDb();
    const joint = await add(db, JOINT);
    await setJoint(db, joint, true, NOW);
    await setJoint(db, joint, false, LATER);
    expect(await days(db, joint)).toEqual(['2026-10-09', '2026-12-09', 1]);
    await setJoint(db, joint, false, new Date('2026-12-20T10:00:00Z')); // twice says nothing new
    expect(await days(db, joint)).toEqual(['2026-10-09', '2026-12-09', 1]);
  });

  test('on the day of the mark it was a mistake: nothing is left of it, and it counts as it did before (M-12)', async () => {
    const { db } = makeTestDb();
    const [joint, second] = [await add(db, JOINT), await add(db, SECOND)];
    await setAccountInBudget(db, joint, false);
    for (const id of [joint, second]) await setJoint(db, id, true, NOW, { counts: true });
    for (const id of [joint, second]) await setJoint(db, id, false, NOW);
    expect([await days(db, joint), await days(db, second)]).toEqual([[null, null, 0], [null, null, 1]]);
  });

  test('later, when the owner says that it never was one: the same', async () => {
    const { db } = makeTestDb();
    const joint = await add(db, JOINT);
    await setAccountInBudget(db, joint, false);
    await setJoint(db, joint, true, NOW, { counts: true });
    await setJoint(db, joint, false, LATER, { never: true });
    expect(await days(db, joint)).toEqual([null, null, 0]);
  });

  test('marked again on that day: as if it had never been off; marked again later: from then on', async () => {
    const { db } = makeTestDb();
    const joint = await add(db, JOINT);
    await setJoint(db, joint, true, NOW);
    await setJoint(db, joint, false, LATER);
    await setJoint(db, joint, true, LATER);
    expect(await days(db, joint)).toEqual(['2026-10-09', null, 0]);
    await setJoint(db, joint, false, LATER);
    await setJoint(db, joint, true, new Date('2027-02-01T10:00:00Z'));
    expect(await days(db, joint)).toEqual(['2027-02-01', null, 0]);
  });

  test('the Count switch of the joint accounts is not its switch any more', async () => {
    const { db } = makeTestDb();
    const [first, second] = [await add(db, JOINT), await add(db, SECOND)];
    for (const id of [first, second]) await setJoint(db, id, true, NOW);
    await setJoint(db, first, false, LATER);
    await setAccountInBudget(db, second, false);
    expect([await days(db, first), await days(db, second)]).toEqual([['2026-10-09', '2026-12-09', 1], ['2026-10-09', null, 0]]);
    await setAccountInBudget(db, first, false);
    await setAccountInBudget(db, second, true);
    expect([(await days(db, first))[2], (await days(db, second))[2]]).toEqual([0, 1]);
  });
});

describe('the question whether there is one', () => {
  const household = (db: Db) => createHouseholdRow(db, { name: 'Home', myMemberId: 'me', now: NOW });

  test('only in a household, and only with a current account on this phone', async () => {
    const { db } = makeTestDb();
    expect(await askJoint(db)).toBe(false);
    await household(db);
    expect(await askJoint(db)).toBe(false);
    await db.update(accounts).set({ role: 'savings' }).where(eq(accounts.id, await add(db, SECOND)));
    expect(await askJoint(db)).toBe(false);
    await add(db, OWN);
    expect(await askJoint(db)).toBe(true);
  });

  test('"We don\'t have one" and a mark both answer it, also after the mark is gone again', async () => {
    const { db } = makeTestDb();
    await household(db);
    const joint = await add(db, JOINT);
    await noJoint(db);
    expect(await askJoint(db)).toBe(false);
    const other = makeTestDb().db;
    await household(other);
    const id = await add(other, JOINT);
    await setJoint(other, id, true, NOW);
    expect(await askJoint(other)).toBe(false);
    await setJoint(other, id, false, NOW);
    expect(await askJoint(other)).toBe(false);
    expect(joint).toBe(id);
  });
});

test('its number was taken for the account of a member before: that is forgotten, their own account is not', async () => {
  const { db } = makeTestDb();
  const joint = await add(db, JOINT);
  const at = (iban: string) => ({ iban, name: 'S. Example', by: ['x'] });
  await setSetting(db, 'share.settle.payer.sa', [at(JOINT), at('NL00TEST0000000011')]);
  await setSetting(db, 'share.settle.payer.ca', [at(JOINT)]);
  await setJoint(db, joint, true, NOW);
  expect(await getSetting(db, 'share.settle.payer.sa')).toEqual([at('NL00TEST0000000011')]);
  expect(await db.select().from(settings).where(eq(settings.key, 'share.settle.payer.ca'))).toEqual([]);
});

test('an account that is not there: nothing', async () => {
  const { db } = makeTestDb();
  await add(db, OWN);
  await setJoint(db, 99, true, NOW);
  expect(await of(db, 1)).toEqual([null, 1]);
});

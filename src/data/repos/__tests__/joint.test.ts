import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { accounts, incomeSources, settings, transactions } from '@/data/schema';
import { setAccountInBudget } from '../bankConnections';
import { upsertAccount } from '../import';
import { setJoint } from '../joint';
import { getSetting, setSetting } from '../settings';

// The joint account (C8, J-1): the day it was marked, and whether it counts in Left to spend. In doubt it does not: what the owner puts on it is a cost of theirs.
const NOW = new Date('2026-10-09T10:00:00Z');
const OWN = 'NL00TEST0000000001', JOINT = 'NL00TEST0000000777', SECOND = 'NL00TEST0000000778';
const add = (db: Db, iban: string) => upsertAccount(db, { iban, provider: 'camt', currency: 'EUR' });
const of = async (db: Db, id: number) => { const [a] = await db.select().from(accounts).where(eq(accounts.id, id)); return [a.jointSince, a.inBudget]; };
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

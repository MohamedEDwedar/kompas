import { eq } from 'drizzle-orm';
import { alerts, commitments, goals, transactions, wishlist } from '@/data/schema';
import { addWish, decideWish } from '@/data/repos/wishlist';
import { wishAdapter } from '@/sharing/adapters/wish';
import { affordHome, type AffordHome } from '@/test-utils/affordHome';
import { evaluateAlerts } from '@/services/alerts/evaluateAlerts';

// The reminder of a wish saved from "Can I afford it?" (Clarity C7, P-8): on the day it fits, moved when that day moves, at most once a period, and it claims
// nothing. Payday 24, salary 3.000, rent 1.000 on the 1st, 1.000 spent on 5 October: on the 14th 1.000 is left for 10 days, 1.200 is there. A sofa of 900 would
// leave 100 where 333,35 must stay, and on the 18th still 200; from 24 October there are 2.000 for 31 days, and it fits.
const now = (day: string, time = '12:00') => new Date(`${day}T${time}:00+0${day < '2026-10-25' ? 2 : 1}:00`);
const TODAY = '2026-10-14';
async function home(balance = 120000) {
  const h = await affordHome({ balance });
  await h.paid('2026-09-24');
  await h.cost('Huur', 100000, 1, {}, '2026-10-01');
  await h.groceries('2026-10-05', 100000);
  return h;
}
const sofa = (h: AffordHome, o: Partial<Parameters<typeof addWish>[1]> = {}) => addWish(h.db, { label: 'Bank', amountCents: 90000, fitsOn: '2026-10-24', ...o }, now(TODAY, '09:00'));
/** The alert step of a sync; what stands for the wishes after it: the day of each reminder. */
async function sync(h: AffordHome, day: string, time?: string) {
  await h.fresh(day);
  await evaluateAlerts(h.db, now(day, time));
  return (await h.db.select().from(alerts).where(eq(alerts.kind, 'wish_decide'))).map((a) => a.scheduledFor).sort();
}
const days = async (h: AffordHome) => (await h.db.select({ fitsOn: wishlist.fitsOn, decideAfter: wishlist.decideAfter }).from(wishlist))[0];

test('it stands on the day it fits, and stays there while nothing changes', async () => {
  const h = await home();
  await sofa(h);
  expect(await sync(h, TODAY)).toEqual(['2026-10-24T18:00:00']);
  expect(await sync(h, '2026-10-16')).toEqual(['2026-10-24T18:00:00']);
  expect(await days(h)).toEqual({ fitsOn: '2026-10-24', decideAfter: '2026-10-24' });
  const [a] = await h.db.select().from(alerts).where(eq(alerts.kind, 'wish_decide'));
  expect(JSON.parse(a.payloadJson)).toEqual({ label: 'Bank', amountCents: 90000, route: '/plan/wishlist' }); // no answer in it: it would be of another day
});

test('a tax of 1.500 in the next period: it fits a period later, and the reminder goes along; back again without it', async () => {
  // 24 October: 3.000 - 1.000 - 1.500 = 500. 24 November: 2.000. The account: 200 + 3.000 - 2.500 - 500 = 200, + 3.000 - 1.000 - 900 - 1.100 = 200.
  const h = await home();
  await sofa(h);
  await sync(h, TODAY);
  const id = await h.cost('Belasting', 150000, 5, { cadence: 'yearly', dueMonth: 11, reserveCents: 0 });
  expect(await sync(h, '2026-10-16')).toEqual(['2026-11-24T18:00:00']);
  expect(await days(h)).toEqual({ fitsOn: '2026-11-24', decideAfter: '2026-11-24' });
  await h.db.update(commitments).set({ active: 0 }).where(eq(commitments.id, id));
  expect(await sync(h, '2026-10-17')).toEqual(['2026-10-24T18:00:00']);
});

describe('it fits before its day', () => {
  const freed = async () => {
    const h = await home(220000);
    await sofa(h);
    await sync(h, TODAY, '10:00');
    await h.db.delete(transactions).where(eq(transactions.bookingDate, '2026-10-05')); // the 1.000 came back: 2.000 left, 1.100 stays
    return h;
  };
  test('at noon: this evening', async () => {
    const h = await freed();
    expect(await sync(h, TODAY)).toEqual(['2026-10-14T18:00:00']);
    expect(await days(h)).toEqual({ fitsOn: TODAY, decideAfter: TODAY });
    expect(await sync(h, TODAY, '21:00')).toEqual(['2026-10-14T18:00:00']);
  });
  test('in the evening: tomorrow, for tonight\'s is past; and then it stays', async () => {
    const h = await freed();
    expect(await sync(h, TODAY, '21:00')).toEqual(['2026-10-15T18:00:00']);
    expect(await sync(h, '2026-10-15', '08:00')).toEqual(['2026-10-15T18:00:00']);
    expect(await sync(h, '2026-10-20')).toEqual(['2026-10-15T18:00:00']); // it still fits, and was said
  });
  test('once a period: after it was said and stopped fitting, the next one waits for the next period', async () => {
    const h = await freed();
    await sync(h, TODAY);
    await h.groceries('2026-10-15', 100000);
    expect(await sync(h, '2026-10-16')).toEqual(['2026-10-14T18:00:00', '2026-10-24T18:00:00']);
    await h.db.delete(transactions).where(eq(transactions.bookingDate, '2026-10-15'));
    expect(await sync(h, '2026-10-18')).toEqual(['2026-10-14T18:00:00', '2026-10-24T18:00:00']);
    expect(await days(h)).toEqual({ fitsOn: '2026-10-24', decideAfter: '2026-10-24' });
  });
});

test('it fits in no period any more: no reminder, and its day stays; when it does again the reminder is back', async () => {
  const h = await home();
  await sofa(h);
  await sync(h, TODAY);
  const id = await h.cost('Lening', 150000, 2, { startDate: '2026-10-16' });
  expect(await sync(h, '2026-10-16')).toEqual([]); // 500 left in every later period
  expect(await sync(h, '2026-10-17')).toEqual([]);
  expect(await days(h)).toEqual({ fitsOn: '2026-10-24', decideAfter: '2026-10-24' });
  await h.db.update(commitments).set({ active: 0 }).where(eq(commitments.id, id));
  expect(await sync(h, '2026-10-18')).toEqual(['2026-10-24T18:00:00']);
});

describe('on payday', () => {
  // Saturday 24 October. 60 is there, and a thing of 150 waits for the salary.
  const payday = async () => {
    const h = await affordHome({ balance: 6000 });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    await h.groceries('2026-10-05', 196000);
    await sofa(h, { amountCents: 15000 });
    expect(await sync(h, TODAY)).toEqual(['2026-10-24T18:00:00']);
    expect(await sync(h, '2026-10-24', '08:00')).toEqual([]); // the income is not in, so nobody can say that it fits
    return h;
  };
  test('the salary comes in at noon: this evening', async () => {
    const h = await payday();
    await h.paid('2026-10-24');
    expect(await sync(h, '2026-10-24', '13:00')).toEqual(['2026-10-24T18:00:00']);
  });
  test('it comes on Monday: Monday evening', async () => {
    const h = await payday();
    await h.paid('2026-10-26');
    expect(await sync(h, '2026-10-26', '13:00')).toEqual(['2026-10-26T18:00:00']);
    expect(await days(h)).toEqual({ fitsOn: '2026-10-26', decideAfter: '2026-10-26' });
  });
});

test('no answer to give, for the statement is too old: the reminder keeps its day (C-36)', async () => {
  const h = await affordHome({ balance: 120000, asOf: '2026-10-13' });
  await h.paid('2026-09-24');
  await h.cost('Huur', 100000, 1, {}, '2026-10-01');
  await h.groceries('2026-10-05', 100000);
  await sofa(h);
  await sync(h, TODAY);
  await h.cost('Belasting', 150000, 5, { cadence: 'yearly', dueMonth: 11, reserveCents: 0 });
  expect(await sync(h, '2026-10-22')).toEqual(['2026-10-24T18:00:00']);
  expect(await days(h)).toEqual({ fitsOn: '2026-10-24', decideAfter: '2026-10-24' });
});

describe('days that are not the app\'s', () => {
  test('a wish typed by hand, and "7 more days": the owner\'s own day, whatever fits', async () => {
    const h = await home(420000);
    const id = await sofa(h, { fitsOn: null, amountCents: 20000 });
    expect(await sync(h, TODAY)).toEqual(['2026-10-21T18:00:00']);
    const [w] = await h.db.select().from(wishlist).where(eq(wishlist.id, id));
    expect(w.fitsOn).toBeNull();
    const other = await sofa(h);
    await decideWish(h.db, other, 'wait', now(TODAY));
    expect(await sync(h, TODAY, '13:00')).toEqual(['2026-10-21T18:00:00', '2026-10-31T18:00:00']);
  });
  test('a wish with a saving plan: the day the plan is ready', async () => {
    const h = await home(420000);
    const id = await sofa(h, { fitsOn: '2026-12-24' });
    const [{ id: goal }] = await h.db.insert(goals).values({ label: 'Bank', targetCents: 70000, monthlyContributionCents: 35000, startsOn: '2026-10-24', deadline: '2026-11-24' }).returning({ id: goals.id });
    await h.db.update(wishlist).set({ goalId: goal }).where(eq(wishlist.id, id));
    expect(await sync(h, TODAY)).toEqual(['2026-12-24T18:00:00']);
  });
});

test('your part of a shared thing: half of 1.800 in the budget, all of it on the account', async () => {
  // On 24 October 900 of the 2.000 is yours. The account pays all of it, and your partner's 900 comes later: 200 + 3.000 - 1.800 - 1.000 - 1.100 = -700; with 1.900 there it is 0.
  const day = async (balance: number) => { const h = await home(balance); await sofa(h, { amountCents: 180000, yourCents: 90000 }); await sync(h, TODAY); return h; };
  expect(await sync(await day(190000), '2026-10-16')).toEqual(['2026-10-24T18:00:00']);
  expect(await sync(await day(189999), '2026-10-16')).toEqual([]);
});

test('a wish that is no longer waiting keeps no reminder, also when your partner closed it', async () => {
  const h = await home();
  const partner = (fields: Record<string, unknown>) => wishAdapter.apply(h.db, 'w1', fields, { author: 'sa', now: now(TODAY) });
  await partner({ label: 'Bank', amountCents: 70000, status: 'parked' });
  expect(await sync(h, TODAY)).toEqual(['2026-10-28T18:00:00']); // theirs, so this phone's cooling-off
  await partner({ status: 'bought', decidedAt: '2026-10-16T10:00:00.000Z' });
  expect(await sync(h, '2026-10-16')).toEqual([]);
});

test('two wishes are each looked at by themselves (P-18)', async () => {
  const h = await home(220000);
  await sofa(h);
  await sofa(h, { label: 'Lamp', amountCents: 60000 }); // 600 of the 1.000 leaves 400: it fits today
  expect(await sync(h, TODAY)).toEqual(['2026-10-14T18:00:00', '2026-10-24T18:00:00']);
});

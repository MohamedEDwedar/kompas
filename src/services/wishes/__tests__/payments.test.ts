import { eq } from 'drizzle-orm';
import { alerts, goals, transactions, wishlist } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleForDay } from '@/engine/cycle';
import { loadCycleInputsMany } from '@/data/repos/cycleBatch';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { addWish, buyNow, buyWish, linkWishTransaction, savePlannedWish, undoBought } from '@/data/repos/wishlist';
import { affordHome, ask, at, type AffordHome } from '@/test-utils/affordHome';
import { answerQuestion } from '@/services/alerts/answers';
import { matchWishes } from '@/services/sync/steps/matchWishes';

// Which thing a payment pays (Clarity C7, C-62, C-63), without a key: a wish must be paid once, whatever the shop is called. Payday 24, salary 3.000, rent 2.300 on
// the 1st: 700 for every period.
const TODAY = '2026-10-14';
async function home(rent = 230000) {
  const h = await affordHome({ balance: 100000 });
  await h.paid('2026-09-24');
  await h.cost('Huur', rent, 1, {}, '2026-10-01');
  return h;
}
const left = async (h: AffordHome, day: string) => cycleQuantities(await loadCycleInputs(h.db, cycleForDay(24, day))).safeCents;
/** The bank brings a payment in, on `seen`. Returns what matchWishes linked by itself. */
async function payment(h: AffordHome, day: string, cents: number, name: string, seen = day) {
  await h.booked(day, -cents, { displayName: name, categoryId: h.cat.overig });
  return matchWishes(h.db, [(await h.db.select().from(transactions)).at(-1)!.id], at(seen));
}
const questions = async (h: AffordHome) => (await h.db.select().from(alerts)).filter((a) => a.kind === 'wish_match_question' && !a.acknowledgedAt).map((a) => ({ id: a.id, ...(JSON.parse(a.payloadJson) as { wish: string; payee: string }) }));
const asked = async (h: AffordHome) => (await questions(h)).map((q) => [q.payee, q.wish]);
const answer = async (h: AffordHome, yes: boolean, day = TODAY) => answerQuestion(h.db, (await questions(h))[0].id, yes, at(day));
const wishes = async (h: AffordHome) => (await h.db.select().from(wishlist)).map((w) => [w.label, w.status, w.transactionId != null]);
const ROME = { label: 'Weekend Rome', fullCents: 200000, yourCents: 200000, plan: { perPeriodCents: 33400, periods: 6, lastCents: 33000, startsOn: '2026-10-24', readyOn: '2027-03-24' } };

describe('two things with one name (C-62)', () => {
  test('a wish of before, and the same with a saving plan: the payment ends the plan, and March has 370', async () => {
    const h = await home();
    await addWish(h.db, { label: 'Weekend Rome', amountCents: 200000 }, at(TODAY));
    await savePlannedWish(h.db, ROME, at(TODAY));
    expect(await payment(h, '2027-03-25', 200000, 'Rome Travel')).toBe(1);
    expect(await wishes(h)).toEqual([['Weekend Rome', 'parked', false], ['Weekend Rome', 'bought', true]]);
    expect([await left(h, '2027-03-25'), await left(h, '2027-04-25')]).toEqual([37000, 70000]);
    expect((await h.db.select().from(goals))[0].active).toBe(0);
  });
  test('"I bought it" for a thing that is on the list too: the payment takes the place of what was bought', async () => {
    const h = await home();
    await addWish(h.db, { label: 'Sneakers', amountCents: 12000 }, at('2026-10-01'));
    await buyNow(h.db, { label: 'Sneakers', amountCents: 12000, yourCents: null }, at(TODAY));
    expect(await payment(h, '2026-10-15', 12000, 'Sneakers Store')).toBe(1);
    expect(await wishes(h)).toEqual([['Sneakers', 'parked', false], ['Sneakers', 'bought', true]]);
    expect(await left(h, TODAY)).toBe(70000 - 12000);
  });
});

describe('a payment with a name that says nothing of the thing is asked about in the Inbox (C-63)', () => {
  test('"Shoes" of 80, marked bought, and 80 to VAN HAREN: 80 too little is left until the owner says yes', async () => {
    const h = await home();
    await buyNow(h.db, { label: 'Shoes', amountCents: 8000, yourCents: null }, at(TODAY));
    expect(await payment(h, '2026-10-15', 8000, 'VAN HAREN')).toBe(0);
    expect(await asked(h)).toEqual([['VAN HAREN', 'Shoes']]);
    expect(await left(h, TODAY)).toBe(70000 - 16000);
    await answer(h, true);
    expect([await left(h, TODAY), await asked(h), await wishes(h)]).toEqual([70000 - 8000, [], [['Shoes', 'bought', true]]]);
  });
  test('a coat of 250, 750 left and 750 there: 300 more is yes', async () => {
    const h = await affordHome({ balance: 75000 });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    await h.groceries('2026-10-05', 100000);
    await buyNow(h.db, { label: 'Winter coat', amountCents: 25000, yourCents: null }, at('2026-10-13'));
    await payment(h, '2026-10-13', 25000, 'C&A', TODAY);
    expect((await ask(h, TODAY, 30000)).answer).not.toBe('yes');
    await answer(h, true);
    expect(await ask(h, TODAY, 30000)).toMatchObject({ answer: 'yes', sum: { leftCents: 75000 } });
  });
  test.each(['bought', 'waiting'] as const)('a trip with a saving plan (%s), paid in one go to KLM: March has 370', async (how) => {
    const h = await home();
    const id = await savePlannedWish(h.db, { ...ROME, label: 'Weekend in Rome' }, at(TODAY));
    if (how === 'bought') await buyWish(h.db, id, at('2027-03-25'));
    await payment(h, '2027-03-26', 200000, 'KLM');
    expect([await left(h, '2027-03-26'), await asked(h)]).toEqual([37000 - 200000, [['KLM', 'Weekend in Rome']]]);
    await answer(h, true, '2027-03-26');
    expect([await left(h, '2027-03-26'), await left(h, '2027-04-26')]).toEqual([37000, 70000]);
  });
  test('marked on Sunday, paid on Saturday: asked, also with the name in it, for nobody closes it by itself; four days before is another payment', async () => {
    for (const [day, name, want] of [['2026-10-17', 'VAN HAREN', 1], ['2026-10-17', 'Shoes Store', 1], ['2026-10-15', 'VAN HAREN', 1], ['2026-10-14', 'VAN HAREN', 0]] as const) {
      const h = await home();
      await buyNow(h.db, { label: 'Shoes', amountCents: 8000, yourCents: null }, at('2026-10-18'));
      expect([day, name, await payment(h, day, 8000, name, '2026-10-19'), (await asked(h)).length]).toEqual([day, name, 0, want]);
    }
  });
  test('two payments that fit: one question at a time, and after No the other', async () => {
    const h = await home();
    await buyNow(h.db, { label: 'Shoes', amountCents: 8000, yourCents: null }, at(TODAY));
    await payment(h, '2026-10-15', 8000, 'VAN HAREN');
    await payment(h, '2026-10-16', 8050, 'Bistro');
    expect(await asked(h)).toEqual([['VAN HAREN', 'Shoes']]);
    await answer(h, false, '2026-10-16');
    expect(await asked(h)).toEqual([['Bistro', 'Shoes']]);
    await answer(h, false, '2026-10-16');
    expect(await asked(h)).toEqual([]);
    expect(await wishes(h)).toEqual([['Shoes', 'bought', false]]);
    await payment(h, '2026-10-17', 4000, 'Kiosk'); // the next sync asks nothing again
    expect(await asked(h)).toEqual([]);
  });
  test('not about a wish without a plan, a fixed cost, money to an own account, another price, or a thing of long ago', async () => {
    const h = await home();
    await addWish(h.db, { label: 'Lamp', amountCents: 4000 }, at('2026-10-01'));
    await h.cost('Sportschool', 8000, 20);
    await buyNow(h.db, { label: 'Shoes', amountCents: 8000, yourCents: null }, at(TODAY));
    await payment(h, '2026-10-15', 4000, 'HEMA');
    await payment(h, '2026-10-15', 8300, 'VAN HAREN');
    await payment(h, '2026-12-15', 8000, 'VAN HAREN');
    for (const tx of [{ merchantKey: 'name:Sportschool' }, { merchantKey: 'transfer:own' }, { categoryId: h.cat.sparen }]) {
      await h.booked('2026-10-16', -8000, tx);
      await matchWishes(h.db, [(await h.db.select().from(transactions)).at(-1)!.id], at('2026-10-16'));
    }
    expect(await asked(h)).toEqual([]);
  });
  test('Undo takes the question away; a payment that is found by its name closes what was asked about the thing', async () => {
    const h = await home();
    const bought = await buyNow(h.db, { label: 'Shoes', amountCents: 8000, yourCents: null }, at(TODAY));
    await payment(h, '2026-10-15', 8000, 'VAN HAREN');
    await undoBought(h.db, bought, at(TODAY));
    expect(await asked(h)).toEqual([]);
    await buyNow(h.db, { label: 'Shoes', amountCents: 8000, yourCents: null }, at('2026-10-16'));
    await payment(h, '2026-10-16', 8000, 'Bistro');
    expect((await asked(h)).length).toBe(1);
    const [w] = await h.db.select().from(wishlist);
    await h.booked('2026-10-17', -8000, { displayName: 'Shoes Store', categoryId: h.cat.overig });
    await linkWishTransaction(h.db, w.id, (await h.db.select().from(transactions)).at(-1)!.id, at('2026-10-17'));
    expect(await asked(h)).toEqual([]);
    expect((await h.db.select().from(alerts).where(eq(alerts.kind, 'wish_match_question'))).every((a) => a.acknowledgedAt)).toBe(true);
  });
});

describe('its payment is filed under something that is no daily spending (C-76)', () => {
  // 3.000 - 1.000 - 500 = 1.500 left on the 14th; a phone of 900, and 1.600 is on the account after it was paid.
  const phone = async (label: string) => {
    const h = await affordHome({ balance: 160000 });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    await h.groceries('2026-10-05', 50000);
    await buyNow(h.db, { label, amountCents: 90000, yourCents: null }, at('2026-10-13'));
    return h;
  };
  const pays = async (h: AffordHome, name: string, categoryId: number | undefined) => {
    await h.booked('2026-10-13', -90000, { displayName: name, categoryId });
    return matchWishes(h.db, [(await h.db.select().from(transactions)).at(-1)!.id], at(TODAY));
  };
  /** Left to spend, also as the reader of many periods has it, and that of the next period. */
  const lefts = async (h: AffordHome) => {
    const cycles = [TODAY, '2026-10-24'].map((d) => cycleForDay(24, d)), one = [];
    for (const c of cycles) one.push(await loadCycleInputs(h.db, c));
    expect(await loadCycleInputsMany(h.db, cycles)).toEqual(one);
    return one.map((i) => cycleQuantities(i).safeCents);
  };
  test.each(['wonen', 'telefoon', null])('under %s: after Yes 600 is left as before, and a thing of 600 is no yes', async (key) => {
    const h = await phone('Phone');
    expect(await pays(h, 'KPN', key ? h.cat[key] : undefined)).toBe(0);
    expect(await lefts(h)).toEqual([60000, 200000]);
    await answer(h, true);
    expect([await lefts(h), await wishes(h)]).toEqual([[60000, 200000], [['Phone', 'bought', true]]]);
    expect((await ask(h, TODAY, 60000)).answer).not.toBe('yes');
  });
  test('tied by a word of its name: the same', async () => {
    const h = await phone('Phone');
    expect(await pays(h, 'The Phone House', h.cat.telefoon)).toBe(1);
    expect(await lefts(h)).toEqual([60000, 200000]);
  });
  test('a payment to a pay-later provider, and one that is a fixed cost by now, count by themselves', async () => {
    const later = await phone('Phone');
    await pays(later, 'KPN', later.cat.openstaand);
    await answer(later, true);
    expect(await lefts(later)).toEqual([150000, 200000]); // its instalments are what comes off
    const fixed = await phone('Phone');
    await pays(fixed, 'KPN', fixed.cat.telefoon);
    await answer(fixed, true);
    const id = await fixed.cost('KPN', 90000, 13);
    await fixed.db.update(transactions).set({ commitmentId: id }).where(eq(transactions.displayName, 'KPN'));
    expect((await lefts(fixed))[0]).toBe(60000);
  });
});

test('marked bought long ago and never tied: the payment of today ends the saving plan of the same name (N-5)', async () => {
  const h = await home();
  await buyNow(h.db, { label: 'Weekend Rome', amountCents: 200000, yourCents: null }, at('2026-10-01'));
  await savePlannedWish(h.db, ROME, at(TODAY));
  expect(await payment(h, '2027-03-25', 200000, 'Rome Travel')).toBe(1);
  expect(await wishes(h)).toEqual([['Weekend Rome', 'bought', false], ['Weekend Rome', 'bought', true]]);
  expect(await left(h, '2027-03-25')).toBe(37000);
});

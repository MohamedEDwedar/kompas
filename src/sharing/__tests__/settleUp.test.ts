import { eq } from 'drizzle-orm';
import { shareDeltas } from '@/data/repos/myShare';
import { listSettlements, recordSettlement } from '@/data/repos/split';
import { acknowledge } from '@/data/repos/alerts';
import { accounts, alerts, commitments, liabilities, liabilityPayments, settings, shareSettlements, transactions } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { answerQuestion } from '@/services/alerts/answers';
import { alertCopy } from '@/services/alerts/copy';
import { clearHousehold } from '../repo';
import { loadBalance, type Proposal } from '../settle';
import { linkPayment, notASettlement, settleByHand, settlementsFor, settleStep, settlingOf, undoSettlement } from '../settleUp';
import { runShareSync } from '../sync';
import { bankRow, on, outbox, phone, receiptToShare, sharePurchase, syncAll, syncBoth, threePhones, twoPhones, type Phone } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8, Task 3 (P-2, P-4 c, P-12). "Me" is a (Sam), b is Sara: she owes me, so my phone gets the credit and hers has the debit. Each test is
// worked out by hand on both phones: the balance is one number with two signs, and what each spent does not move when money goes from one to the other.
const at = (day: string, hour = 12) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00Z`);
const account = (iban: string, name: string) => ({ counterpartyIban: iban, counterpartyName: name, merchantKey: `iban:${iban}` });
const SARA = account('NL00TEST0000000011', 'S. Example'), FRIEND = account('NL00TEST0000000022', 'F. Example');
type Two = Awaited<ReturnType<typeof twoPhones>>;

/** I pay `cents` on `day`, Sara owes half of it, and both phones know. */
async function buy(t: Two, day: string, cents: number, now = at(day)): Promise<void> {
  const tx = await bankRow(t.a, { day, cents: -cents, category: CATEGORY_KEY.groceries });
  await sharePurchase(t.a, { transactionId: tx }, { cents, others: { [t.B]: cents / 2 }, day }, now);
  await syncBoth(t.a, t.b, t.carrier, now);
}
const start = async (cents = 10000): Promise<Two> => { const t = await twoPhones(); await buy(t, '2026-10-02', cents); return t; };
const credit = (t: Two, day: string, cents: number, who: Partial<typeof transactions.$inferInsert> = SARA) => bankRow(t.a, { day, cents, category: null, ...who });
const SAM = account('NL00TEST0000000099', 'Sam');
/** Sara's transfer to me, unless it is said to be something else. */
const debit = (t: Two, day: string, cents: number, o: Partial<typeof transactions.$inferInsert> & { category?: string | null } = {}) => bankRow(t.b, { day, cents: -cents, category: CATEGORY_KEY.other, ...SAM, ...o });
/** How many settle-ups the step after a sync recorded or found the row of. */
const step = async (p: Phone, day: string) => (await on(p, () => settleStep(p.db, at(day)))).linked;
const proposals = async (t: Two, day: string) => (await on(t.a, () => loadBalance(t.a.db, at(day))))!.proposals;
/** What Sara owes on my phone, and on hers (below zero: she owes). */
const owed = async (t: Two, day: string) => Promise.all([t.a, t.b].map(async (p) => (await on(p, () => loadBalance(p.db, at(day))))!.rows[0].cents));
/** Record, on the sheet that a proposal opened. */
const yes = (t: Two, p: Proposal, day: string) => on(t.a, () => recordSettlement(t.a.db, { fromId: p.memberId, toId: t.A, amountCents: p.amountCents, day: p.day, transactionId: p.transactionId }, at(day)));
/** The owner says yes to the proposal, as the sheet does. */
async function confirm(t: Two, day: string): Promise<void> {
  const [p] = await proposals(t, day);
  expect(await yes(t, p, day)).not.toBeNull();
}
/** Sara paid once before and I confirmed it: her account is known. Then I buy for `cents` again. */
async function known(cents = 10000): Promise<Two> {
  const t = await twoPhones();
  await buy(t, '2026-09-28', 2000);
  await credit(t, '2026-09-29', 1000);
  await confirm(t, '2026-09-29');
  await buy(t, '2026-10-02', cents);
  expect(await owed(t, '2026-10-02')).toEqual([cents / 2, -cents / 2]);
  return t;
}
const settled = async (p: Phone) => (await listSettlements(p.db)).map((s) => [s.amountCents, s.day, s.transactionId]);
const linked = async (p: Phone) => (await listSettlements(p.db)).flatMap((s) => s.transactionId ?? []);
const payers = async (p: Phone) => (await p.db.select({ k: settings.key }).from(settings)).filter((s) => s.k.startsWith('share.settle.payer.')).length;
const newest = async (p: Phone) => (await listSettlements(p.db)).at(-1)!;

describe('the member who gets the money', () => {
  test('the first time the app asks; from then on a payment of what is owed from that account is recorded by itself, and both phones are even', async () => {
    const t = await start();
    const first = await credit(t, '2026-10-03', 5000);
    expect(await step(t.a, '2026-10-03')).toBe(0);
    expect(await settled(t.a)).toEqual([]);
    expect(await proposals(t, '2026-10-03')).toEqual([{ memberId: t.B, amountCents: 5000, day: '2026-10-03', transactionId: first, from: 'S. Example', keeps: true }]);
    await confirm(t, '2026-10-03');
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-03'));
    expect(await owed(t, '2026-10-03')).toEqual([0, 0]);

    await buy(t, '2026-10-05', 6000);
    const second = await credit(t, '2026-10-06', 3000);
    expect(await step(t.a, '2026-10-06')).toBe(1);
    expect(await step(t.a, '2026-10-06')).toBe(0); // once
    expect(await settled(t.a)).toEqual([[5000, '2026-10-03', first], [3000, '2026-10-06', second]]);
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-06'));
    expect(await owed(t, '2026-10-06')).toEqual([0, 0]);
  });

  test('the account stays on this phone: it is in no record', async () => {
    const t = await start();
    await credit(t, '2026-10-03', 5000);
    await confirm(t, '2026-10-03');
    expect(await payers(t.a)).toBe(1);
    const sent = (await outbox(t.a.db)).map((r) => r.record).join('\n');
    expect(sent).toContain('"field":"amountCents"');
    for (const secret of [SARA.counterpartyIban, SARA.counterpartyName, 'transactionId']) expect(sent).not.toContain(secret);
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-03'));
    expect(await payers(t.b)).toBe(0);
  });

  test('a friend sends the same amount: nothing is settled by itself, and when Sara\'s own payment is there it is hers that counts', async () => {
    const t = await known();
    const friends = await credit(t, '2026-10-03', 5000, FRIEND);
    expect(await step(t.a, '2026-10-03')).toBe(0);
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-03'));
    expect(await owed(t, '2026-10-03')).toEqual([5000, -5000]); // nobody is even by a friend's money
    expect(await proposals(t, '2026-10-03')).toMatchObject([{ transactionId: friends, from: 'F. Example' }]); // asked, with the name
    const hers = await credit(t, '2026-10-04', 5000);
    expect(await proposals(t, '2026-10-04')).toMatchObject([{ transactionId: hers }]);
    expect(await step(t.a, '2026-10-04')).toBe(1);
    expect((await newest(t.a)).transactionId).toBe(hers);
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-04'));
    expect(await owed(t, '2026-10-04')).toEqual([0, 0]);
  });

  test('two credits of one amount from her: the app does not choose. One is confirmed, and the other is no second payment of a debt that is gone', async () => {
    const t = await known();
    const one = await credit(t, '2026-10-03', 5000);
    const two = await credit(t, '2026-10-04', 5000);
    expect(await step(t.a, '2026-10-04')).toBe(0);
    expect(await owed(t, '2026-10-04')).toEqual([5000, -5000]);
    await confirm(t, '2026-10-04');
    expect(await step(t.a, '2026-10-04')).toBe(0);
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-04'));
    expect([await linked(t.a), await owed(t, '2026-10-04')]).toEqual([[expect.any(Number), one], [0, 0]]);
    expect(await proposals(t, '2026-10-04')).toEqual([]);
    expect(await linked(t.a)).not.toContain(two);
  });

  test('she sends another amount: it is proposed because the account is known, and the balance turns when it was too much', async () => {
    const less = await known();
    await credit(less, '2026-10-03', 4000);
    expect(await step(less.a, '2026-10-03')).toBe(0);
    await confirm(less, '2026-10-03');
    await syncBoth(less.a, less.b, less.carrier, at('2026-10-03'));
    expect(await owed(less, '2026-10-03')).toEqual([1000, -1000]);

    const more = await known();
    await credit(more, '2026-10-03', 6000);
    await confirm(more, '2026-10-03');
    await syncBoth(more.a, more.b, more.carrier, at('2026-10-03'));
    expect(await owed(more, '2026-10-03')).toEqual([-1000, 1000]);

    const strange = await start();
    await credit(strange, '2026-10-03', 4000); // the first time ever, and not what she owes: that can be anybody's
    expect(await proposals(strange, '2026-10-03')).toEqual([]);
  });

  test('in two parts, 60 and 40 of the 100 she owes: the first is asked, and what is left is recorded by itself', async () => {
    const t = await known(20000);
    const parts = [await credit(t, '2026-10-03', 6000), await credit(t, '2026-10-04', 4000)];
    expect(await step(t.a, '2026-10-04')).toBe(0);
    await confirm(t, '2026-10-04');
    expect((await newest(t.a)).transactionId).toBe(parts[0]);
    expect(await step(t.a, '2026-10-04')).toBe(1);
    expect((await linked(t.a)).slice(-2)).toEqual(parts);
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-04'));
    expect(await owed(t, '2026-10-04')).toEqual([0, 0]);
  });

  test('money that came before the debt settles nothing by itself: she sent it for something else', async () => {
    const t = await known(2000);
    await credit(t, '2026-10-03', 1000);
    await step(t.a, '2026-10-03');
    await credit(t, '2026-10-04', 5000); // a present
    await buy(t, '2026-10-02', 10000, at('2026-10-06')); // shared four days later: she cannot have known
    expect(await step(t.a, '2026-10-06')).toBe(0);
    expect(await proposals(t, '2026-10-06')).toMatchObject([{ amountCents: 5000 }]); // the owner can say yes
    expect(await owed(t, '2026-10-06')).toEqual([5000, -5000]);
  });

  test('a settle-up written down by hand whose credit came too late to be matched is not recorded a second time', async () => {
    const t = await known();
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 5000, day: '2026-10-02' }, at('2026-10-02')));
    await buy(t, '2026-10-03', 10000); // she owes another 50
    await credit(t, '2026-10-08', 5000); // which of the two is it for?
    expect(await step(t.a, '2026-10-08')).toBe(0);
    expect(await proposals(t, '2026-10-08')).toHaveLength(1);
  });

  test('an account that pays for many people is never known: a payment request, a payment service, or a name the owner did not confirm', async () => {
    const TIKKIE = 'NL00TEST0000000033';
    for (const [first, then] of [
      [{ counterpartyIban: TIKKIE, counterpartyName: 'S. Example via Tikkie', merchantKey: 'name:S. EXAMPLE' }, { counterpartyIban: TIKKIE, counterpartyName: 'F. Example via Tikkie', merchantKey: 'name:F. EXAMPLE' }],
      [account(TIKKIE, 'AAB INZ TIKKIE'), account(TIKKIE, 'AAB INZ TIKKIE')],
      [account(TIKKIE, 'S. Example'), account(TIKKIE, 'F. Example')],
      ...['Betaalverzoek', 'Payment request S. Example', 'Snelgeld B.V.', 'Stichting Betaalgemak'].map((name) => [account(TIKKIE, name), account(TIKKIE, name)]),
    ]) {
      const t = await start();
      await credit(t, '2026-10-03', 5000, first);
      await confirm(t, '2026-10-03');
      await buy(t, '2026-10-04', 6000);
      await credit(t, '2026-10-05', 3000, then);
      expect(await step(t.a, '2026-10-05')).toBe(0);
      expect(await proposals(t, '2026-10-05')).toHaveLength(1);
    }
  });

  test('my own transfer, a credit that something else claims and one older than a month are not proposed', async () => {
    const t = await start();
    const [{ iban }] = await t.a.db.select({ iban: accounts.iban }).from(accounts);
    await credit(t, '2026-10-03', 5000, account(iban!, 'Sam'));
    expect(await proposals(t, '2026-10-03')).toEqual([]);
    const { receiptId } = await receiptToShare(t.a, { day: '2026-10-03', cents: 5000 });
    await credit(t, '2026-10-03', 5000, { ...SARA, receiptId });
    expect(await proposals(t, '2026-10-03')).toEqual([]);
    await credit(t, '2026-10-03', 5000);
    expect(await proposals(t, '2026-11-03')).toHaveLength(1);
    expect(await proposals(t, '2026-11-04')).toEqual([]);
  });

  test('two members who owe the same: each is settled by their own account', async () => {
    const t = await threePhones();
    const share = async (day: string, cents: number) => {
      const tx = await bankRow(t.a, { day, cents: -cents * 3, category: CATEGORY_KEY.groceries });
      await sharePurchase(t.a, { transactionId: tx }, { cents: cents * 3, others: { [t.B]: cents, [t.C]: cents }, day }, at(day));
      await syncAll(t.phones, t.carrier, at(day));
    };
    const rows = async (p: Phone, day: string) => Object.fromEntries((await on(p, () => loadBalance(p.db, at(day))))!.rows.map((r) => [r.memberId, r.cents]));
    await share('2026-09-28', 1000);
    for (const [who, member] of [[SARA, t.B], [FRIEND, t.C]] as const) {
      const tx = await credit(t, '2026-09-29', 1000, who);
      await on(t.a, () => recordSettlement(t.a.db, { fromId: member, toId: t.A, amountCents: 1000, day: '2026-09-29', transactionId: tx }, at('2026-09-29')));
    }
    await share('2026-10-02', 4000);
    await credit(t, '2026-10-03', 4000, FRIEND);
    expect(await step(t.a, '2026-10-03')).toBe(1);
    await syncAll(t.phones, t.carrier, at('2026-10-03'));
    expect(await rows(t.a, '2026-10-03')).toEqual({ [t.B]: 4000, [t.C]: 0 });
    expect(await rows(t.b, '2026-10-03')).toEqual({ [t.A]: -4000, [t.C]: 0 });
    expect(await proposals(t, '2026-10-03')).toEqual([]);
  });

  test('Sara and Cas pay from one account and always owe the same: asked for both of them, by the name the owner taps', async () => {
    const t = await threePhones();
    const share = async (day: string, cents: number) => {
      const tx = await bankRow(t.a, { day, cents: -cents * 3, category: CATEGORY_KEY.groceries });
      await sharePurchase(t.a, { transactionId: tx }, { cents: cents * 3, others: { [t.B]: cents, [t.C]: cents }, day }, at(day));
      await syncAll(t.phones, t.carrier, at(day));
    };
    const owes = async (day: string) => Object.fromEntries((await on(t.a, () => loadBalance(t.a.db, at(day))))!.rows.map((r) => [r.memberId, r.cents]));
    await share('2026-09-28', 1000);
    const first = await credit(t, '2026-09-29', 1000);
    await yes(t, { memberId: t.B, amountCents: 1000, day: '2026-09-29', transactionId: first }, '2026-09-29'); // known as Sara's
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.C, toId: t.A, amountCents: 1000, day: '2026-09-29' }, at('2026-09-29')));
    await share('2026-10-02', 4000);
    const tx = await credit(t, '2026-10-03', 4000); // Cas pays his 40
    expect(await step(t.a, '2026-10-03')).toBe(0);
    const offered = await proposals(t, '2026-10-03');
    expect(offered.map((p) => [p.memberId, p.transactionId]).sort()).toEqual([[t.B, tx], [t.C, tx]].sort());
    await yes(t, offered.find((p) => p.memberId === t.C)!, '2026-10-03');
    expect(await owes('2026-10-03')).toEqual({ [t.B]: 4000, [t.C]: 0 });
    expect(await proposals(t, '2026-10-03')).toEqual([]);
  });

  test('Sara is even and Cas pays from her account: it is offered for him, and one written down by hand gets that row', async () => {
    const t = await threePhones();
    const tx = await bankRow(t.a, { day: '2026-09-28', cents: -3000, category: CATEGORY_KEY.groceries });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 3000, others: { [t.B]: 1000, [t.C]: 1000 }, day: '2026-09-28' }, at('2026-09-28'));
    const hers = await credit(t, '2026-09-29', 1000);
    await yes(t, { memberId: t.B, amountCents: 1000, day: '2026-09-29', transactionId: hers }, '2026-09-29');
    const his = await credit(t, '2026-09-30', 1000);
    expect((await proposals(t, '2026-09-30')).map((p) => [p.memberId, p.transactionId])).toEqual([[t.C, his]]);
    expect(await step(t.a, '2026-09-30')).toBe(0);
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.C, toId: t.A, amountCents: 1000, day: '2026-09-30' }, at('2026-09-30')));
    expect([await step(t.a, '2026-09-30'), (await newest(t.a)).transactionId]).toEqual([1, his]);
  });

  test('two runs at once record one settle-up', async () => {
    const t = await known();
    await credit(t, '2026-10-03', 5000);
    expect((await Promise.all([step(t.a, '2026-10-03'), step(t.a, '2026-10-03')])).sort()).toEqual([0, 1]);
    expect(await settled(t.a)).toHaveLength(2);
  });
});

describe('the Inbox says what the app recorded by itself and asks the rest, in the words of the card', () => {
  const inbox = async (p: Phone, lang: 'en' | 'nl' = 'en') => (await p.db.select().from(alerts)).filter((a) => a.acknowledgedAt == null)
    .map((a) => { const x = alertCopy(a.kind as never, JSON.parse(a.payloadJson), lang)!; return [x.title, x.body]; });
  const idOf = async (p: Phone, kind: string) => (await p.db.select().from(alerts)).filter((a) => a.kind === kind).at(-1)!.id;
  const answer = (t: Two, id: number, yes: boolean, day: string) => on(t.a, () => answerQuestion(t.a.db, id, yes, at(day)));

  test('asked once while the question stands; Yes records it, and a second Yes does nothing', async () => {
    const t = await start();
    const tx = await credit(t, '2026-10-03', 5000);
    for (const day of ['2026-10-03', '2026-10-04']) await step(t.a, day);
    expect(await inbox(t.a)).toEqual([['€50.00 came in on 3 Oct', '⁨S. Example⁩ · Is this from ⁨Sara⁩?']]);
    expect(await inbox(t.b)).toEqual([]); // hers has nothing to say about money that came in here
    const id = await idOf(t.a, 'settle_question');
    expect(await answer(t, id, true, '2026-10-04')).toBe('balance');
    expect(await settled(t.a)).toEqual([[5000, '2026-10-03', tx]]);
    expect(await answer(t, id, true, '2026-10-04')).toBeUndefined();
    expect([(await settled(t.a)).length, await inbox(t.a)]).toEqual([1, []]);
  });

  test('No: never asked again; answered on Plan → Shared or recorded by hand: the row goes', async () => {
    const t = await start();
    await credit(t, '2026-10-03', 5000);
    await step(t.a, '2026-10-03');
    await answer(t, await idOf(t.a, 'settle_question'), false, '2026-10-03');
    await step(t.a, '2026-10-04');
    expect([await settled(t.a), await inbox(t.a)]).toEqual([[], []]);
    await credit(t, '2026-10-05', 5000);
    await step(t.a, '2026-10-05');
    expect(await inbox(t.a)).toHaveLength(1);
    expect(await on(t.a, () => settleByHand(t.a.db, { memberId: t.B, amountCents: 5000, day: '2026-10-05', owedCents: 5000, since: at('2026-10-05').toISOString() }, at('2026-10-05')))).toBe('recorded');
    await step(t.a, '2026-10-05');
    expect([await settled(t.a), await inbox(t.a)]).toEqual([[[5000, '2026-10-05', expect.any(Number)]], []]);
  });

  test('another amount from her account says what she owed; what is asked changes with what is owed', async () => {
    const t = await known(); // she owes 50.00
    await credit(t, '2026-10-03', 6000);
    await step(t.a, '2026-10-03');
    expect(await inbox(t.a)).toEqual([['€60.00 came in, ⁨Sara⁩ owed €50.00', '⁨S. Example⁩ · Is this to settle up?']]);
    await buy(t, '2026-10-04', 2000); // now she owes 60.00, but part of it is of after she paid: still asked, in other words
    await step(t.a, '2026-10-04');
    expect(await inbox(t.a)).toEqual([['€60.00 came in on 3 Oct', '⁨S. Example⁩ · Is this from ⁨Sara⁩?']]);
  });

  test('recorded by itself: said once, and "Not from Sara" on that row takes it back, also after it was read', async () => {
    const t = await known();
    await credit(t, '2026-10-03', 5000);
    await step(t.a, '2026-10-03');
    await step(t.a, '2026-10-04');
    expect(await inbox(t.a)).toEqual([['€50.00 from ⁨Sara⁩ recorded as settled', 'It came from the account you confirmed earlier.']]);
    expect((await inbox(t.a, 'nl'))[0]).toEqual(['€ 50,00 van ⁨Sara⁩ verrekend', 'Het kwam van de rekening die je eerder bevestigde.']);
    const id = await idOf(t.a, 'settle_recorded');
    await on(t.a, () => acknowledge(t.a.db, id, at('2026-10-04')));
    expect(await answer(t, id, false, '2026-10-05')).toBe('balance');
    expect((await owed(t, '2026-10-05'))[0]).toBe(5000);
    expect((await t.a.db.select().from(alerts)).filter((a) => a.kind === 'settle_recorded')).toEqual([]);
    await step(t.a, '2026-10-05');
    expect(await inbox(t.a)).toEqual([]);
  });

  test('leaving the household takes the rows along: they name who paid what', async () => {
    const t = await start();
    await credit(t, '2026-10-03', 5000);
    await step(t.a, '2026-10-03');
    await on(t.a, () => clearHousehold(t.a.db));
    expect(await t.a.db.select().from(alerts)).toEqual([]);
  });
});

test('a payment\'s own page: what it stands for and with whom, or which settle-up it may have paid', async () => {
  const t = await start();
  const mine = await credit(t, '2026-10-03', 5000);
  await confirm(t, '2026-10-03');
  await syncBoth(t.a, t.b, t.carrier, at('2026-10-03'));
  const hers = await debit(t, '2026-10-03', 5000, { merchantKey: 'name:SAM' }); // a request: not taken by itself
  const { shareId } = await newest(t.a);
  const of = (p: Phone, id: number) => on(p, () => settlingOf(p.db, id));
  expect(await of(t.a, mine)).toEqual({ settled: { shareId, name: 'Sara', received: true }, offers: [] });
  expect(await of(t.b, hers)).toMatchObject({ settled: null, offers: [{ shareId, name: 'Sam' }] });
  await on(t.b, () => linkPayment(t.b.db, shareId!, hers));
  expect(await of(t.b, hers)).toEqual({ settled: { shareId, name: 'Sam', received: false }, offers: [] });
  expect(await of(phone(), 1)).toEqual({ settled: null, offers: [] });
});

describe('"Not from Sara"', () => {
  test('it stays undone: the credit is not recorded or proposed at the next syncs, she owes it again on both phones, and the app asks again', async () => {
    const t = await known();
    await credit(t, '2026-10-03', 5000);
    const paid = await debit(t, '2026-10-03', 5000);
    expect(await step(t.a, '2026-10-03')).toBe(1);
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-03'));
    expect(await step(t.b, '2026-10-03')).toBe(1);
    expect(await linked(t.b)).toEqual([paid]);

    const { shareId } = await newest(t.a);
    expect(await on(t.b, () => undoSettlement(t.b.db, shareId!, at('2026-10-04')))).toBe(false); // hers to ask, mine to do
    expect(await on(t.a, () => undoSettlement(t.a.db, shareId!, at('2026-10-04')))).toBe(true);
    for (const day of ['2026-10-04', '2026-10-05']) {
      await syncBoth(t.a, t.b, t.carrier, at(day));
      expect([await step(t.a, day), await step(t.b, day)]).toEqual([0, 0]);
      expect(await owed(t, day)).toEqual([5000, -5000]);
      expect(await proposals(t, day)).toEqual([]);
    }
    expect([await listSettlements(t.a.db), await listSettlements(t.b.db)].map((l) => l.length)).toEqual([1, 1]); // the one before stays
    expect((await on(t.b, () => shareDeltas(t.b.db, '2026-10-01', '2026-10-31'))).filter((d) => d.transactionId === paid)).toEqual([]); // her payment is spending again
    await credit(t, '2026-10-06', 5000);
    expect(await step(t.a, '2026-10-06')).toBe(0);
    expect(await proposals(t, '2026-10-06')).toHaveLength(1);
  });

  test('the same row read again after "Reset transactions" is still refused; another payment is not', async () => {
    const t = await known();
    const tx = await credit(t, '2026-10-03', 5000);
    await step(t.a, '2026-10-03');
    await on(t.a, async () => undoSettlement(t.a.db, (await newest(t.a)).shareId!, at('2026-10-04')));
    await t.a.db.delete(transactions).where(eq(transactions.id, tx));
    await credit(t, '2026-10-03', 5000);
    expect(await proposals(t, '2026-10-04')).toEqual([]);
    await credit(t, '2026-10-04', 5000);
    expect(await proposals(t, '2026-10-04')).toHaveLength(1);
  });

  test('undone here while her phone is offline: her own changes meanwhile do not bring it back, and both end at the same balance', async () => {
    const t = await known();
    await credit(t, '2026-10-03', 5000);
    const paid = await debit(t, '2026-10-03', 5000);
    await step(t.a, '2026-10-03');
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-03'));
    await step(t.b, '2026-10-03');
    // offline: she shares a purchase of her own, I undo
    const hers = await bankRow(t.b, { day: '2026-10-04', cents: -2000, category: CATEGORY_KEY.groceries });
    await sharePurchase(t.b, { transactionId: hers }, { cents: 2000, others: { [t.A]: 1000 }, day: '2026-10-04' }, at('2026-10-04'));
    await on(t.a, async () => undoSettlement(t.a.db, (await newest(t.a)).shareId!, at('2026-10-04')));
    await on(t.a, () => runShareSync(t.a.db, t.carrier, at('2026-10-04')));
    expect(await linked(t.b)).toEqual([paid]); // she does not know yet
    await syncBoth(t.b, t.a, t.carrier, at('2026-10-05'));
    for (const p of [t.a, t.b]) expect(await step(p, '2026-10-05')).toBe(0);
    expect(await owed(t, '2026-10-05')).toEqual([4000, -4000]);
    expect(await linked(t.b)).toEqual([]);
  });

  test('a proposal can be refused before anything is recorded; the next one is offered', async () => {
    const t = await start();
    const friends = await credit(t, '2026-10-03', 5000, FRIEND);
    const hers = await credit(t, '2026-10-04', 5000);
    expect(await proposals(t, '2026-10-04')).toMatchObject([{ transactionId: friends }]);
    expect(await on(t.a, () => notASettlement(t.a.db, friends))).toBe(true);
    expect(await proposals(t, '2026-10-04')).toMatchObject([{ transactionId: hers }]);
  });

  test('undone by mistake: written down again by hand, the settle-up has its credit again', async () => {
    const t = await start();
    const tx = await credit(t, '2026-10-03', 5000);
    await confirm(t, '2026-10-03');
    await on(t.a, async () => undoSettlement(t.a.db, (await newest(t.a)).shareId!, at('2026-10-04')));
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 5000, day: '2026-10-03' }, at('2026-10-05')));
    expect([await step(t.a, '2026-10-05'), await linked(t.a)]).toEqual([1, [tx]]);
    expect(await payers(t.a)).toBe(0); // the matcher found it, the owner did not say whose account it is
  });

  test('the account stays known while another payment confirms it', async () => {
    const t = await known(4000);
    await credit(t, '2026-10-03', 3000);
    await confirm(t, '2026-10-03'); // confirmed twice now
    await on(t.a, async () => undoSettlement(t.a.db, (await newest(t.a)).shareId!, at('2026-10-04')));
    await credit(t, '2026-10-05', 2000);
    expect(await step(t.a, '2026-10-05')).toBe(1);
    expect(await payers(t.a)).toBe(1);
  });
});

describe('the member who pays', () => {
  /** I said that Sara paid me 50 on the 4th, and her phone has heard it. */
  async function paid(day = '2026-10-04'): Promise<Two> {
    const t = await start();
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 5000, day }, at(day)));
    await syncBoth(t.a, t.b, t.carrier, at(day));
    return t;
  }

  test('her debit is found, whatever it was filed under, and counts in nothing; its category stays', async () => {
    const t = await paid();
    const tx = await debit(t, '2026-10-03', 5000);
    expect(await step(t.b, '2026-10-04')).toBe(1);
    expect(await linked(t.b)).toEqual([tx]);
    expect((await on(t.b, () => shareDeltas(t.b.db, '2026-10-01', '2026-10-31'))).filter((d) => d.transactionId === tx)).toMatchObject([{ cents: -5000, categoryKey: CATEGORY_KEY.other }]);
    expect(await step(t.b, '2026-10-05')).toBe(0);
  });

  test('two debits that fit: neither is taken, and the page of each offers it', async () => {
    const t = await paid();
    const [one, two] = [await debit(t, '2026-10-03', 5000), await debit(t, '2026-10-04', 5000, { merchantKey: 'name:PETROL', displayName: 'Petrol' })];
    expect(await step(t.b, '2026-10-04')).toBe(0);
    const { shareId } = await newest(t.b);
    for (const tx of [one, two]) expect(await on(t.b, () => settlementsFor(t.b.db, tx))).toEqual([{ shareId, memberId: t.A, name: 'Sam' }]);
    expect(await on(t.b, () => linkPayment(t.b.db, shareId!, one))).toBe(true);
    expect(await linked(t.b)).toEqual([one]);
    expect(await on(t.b, () => settlementsFor(t.b.db, two))).toEqual([]);
    expect(await on(t.b, () => linkPayment(t.b.db, shareId!, two))).toBe(false);
  });

  test('she paid in cash and filled up for the same amount: a card payment is never taken for it, it stays spending; its page offers it', async () => {
    const t = await paid();
    const petrol = await debit(t, '2026-10-02', 5000, { counterpartyIban: null, counterpartyName: null, merchantKey: 'name:PETROL', displayName: 'Petrol' });
    expect([await step(t.b, '2026-10-04'), await linked(t.b)]).toEqual([0, []]);
    expect((await on(t.b, () => shareDeltas(t.b.db, '2026-10-01', '2026-10-31'))).filter((d) => d.transactionId === petrol)).toEqual([]);
    expect(await on(t.b, () => settlementsFor(t.b.db, petrol))).toHaveLength(1);
    const request = await debit(t, '2026-10-04', 5000, { counterpartyName: 'Sam via Tikkie', merchantKey: 'name:SAM' }); // she did pay by a request: she can say so
    expect(await step(t.b, '2026-10-04')).toBe(0);
    expect(await on(t.b, async () => linkPayment(t.b.db, (await newest(t.b)).shareId!, request))).toBe(true);
  });

  test('a debit that is something else is not her payment, also when it is the only one', async () => {
    const cases: [string, (t: Two) => Promise<unknown>][] = [
      ['a shared purchase of hers', async (t) => { const tx = await debit(t, '2026-10-04', 5000); await sharePurchase(t.b, { transactionId: tx }, { cents: 5000, others: { [t.A]: 2500 }, day: '2026-10-04' }, at('2026-10-04')); }],
      ['a debit shared through its receipt', async (t) => { const tx = await debit(t, '2026-10-04', 5000); const { purchaseId } = await receiptToShare(t.b, { day: '2026-10-04', cents: 5000, transactionId: tx }); await sharePurchase(t.b, { purchaseId }, { cents: 5000, others: { [t.A]: 2500 }, day: '2026-10-04' }, at('2026-10-04')); }],
      ['a fixed cost', async (t) => {
        const [{ id }] = await t.b.db.insert(commitments).values({ label: 'Gym', amountCents: 5000, cadence: 'monthly', dueDay: 4, categoryId: 1, active: 1, confirmed: 1 }).returning({ id: commitments.id });
        await debit(t, '2026-10-04', 5000, { commitmentId: id });
      }],
      ['a part of an order paid later', async (t) => {
        const tx = await debit(t, '2026-10-04', 5000);
        const [{ id }] = await t.b.db.insert(liabilities).values({ label: 'Provider', provider: 'klarna', openingBalanceCents: 5000, currentBalanceCents: 5000, updatedAt: 't' }).returning({ id: liabilities.id });
        await t.b.db.insert(liabilityPayments).values({ liabilityId: id, transactionId: tx, amountCents: 5000, date: '2026-10-04' });
      }],
      ['cash', (t) => debit(t, '2026-10-04', 5000, { category: CATEGORY_KEY.cash })],
      ['a row that never was on the bank', (t) => debit(t, '2026-10-04', 5000, { source: 'manual' })],
      ['her own transfer', async (t) => { const [{ iban }] = await t.b.db.select({ iban: accounts.iban }).from(accounts); await debit(t, '2026-10-04', 5000, { counterpartyIban: iban }); }],
      ['five days before it came in', (t) => debit(t, '2026-09-29', 5000)],
      ['two days after', (t) => debit(t, '2026-10-06', 5000)],
      ['another amount', (t) => debit(t, '2026-10-04', 5001)],
    ];
    for (const [what, make] of cases) {
      const t = await paid();
      await make(t);
      expect([what, await step(t.b, '2026-10-06')]).toEqual([what, 0]);
    }
  });

  test('the wrong debit was taken: the owner says so, it is spending again, and it is not taken twice', async () => {
    const t = await paid();
    const petrol = await debit(t, '2026-10-03', 5000);
    await step(t.b, '2026-10-04');
    expect(await on(t.b, () => notASettlement(t.b.db, petrol))).toBe(true);
    expect([await linked(t.b), await step(t.b, '2026-10-04')]).toEqual([[], 0]);
    const real = await debit(t, '2026-10-04', 5000);
    expect([await step(t.b, '2026-10-05'), await linked(t.b)]).toEqual([1, [real]]);
    expect(await owed(t, '2026-10-05')).toEqual([0, 0]); // a link never moves the balance
  });

  test('a statement that comes weeks later: both sides still find their row', async () => {
    const t = await paid();
    const [mine, hers] = [await credit(t, '2026-10-04', 5000), await debit(t, '2026-10-04', 5000)];
    expect([await step(t.a, '2026-12-20'), await step(t.b, '2026-12-20')]).toEqual([1, 1]);
    expect([await linked(t.a), await linked(t.b)]).toEqual([[mine], [hers]]);
  });
});

test('without a household there is nothing to settle', async () => {
  const p = phone();
  expect(await on(p, () => settleStep(p.db, at('2026-10-04')))).toEqual({ linked: 0 });
  expect(await on(p, () => undoSettlement(p.db, 'x', at('2026-10-04')))).toBe(false);
});

describe('one payment, one settle-up (E-1)', () => {
  test('the app records the payment while the sheet is open: Record adds nothing, and both phones are even', async () => {
    const t = await known();
    const tx = await credit(t, '2026-10-03', 5000);
    const [p] = await proposals(t, '2026-10-03'); // the owner taps it
    expect(await step(t.a, '2026-10-03')).toBe(1); // the sync gets to the settle-ups
    expect(await yes(t, p, '2026-10-03')).toBeNull();
    expect((await settled(t.a)).slice(1)).toEqual([[5000, '2026-10-03', tx]]);
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-03'));
    expect(await owed(t, '2026-10-03')).toEqual([0, 0]);
  });

  test('Record and the step at the same moment, in either order', async () => {
    for (const first of ['owner', 'app']) {
      const t = await known();
      await credit(t, '2026-10-03', 5000);
      const [p] = await proposals(t, '2026-10-03');
      const both = [() => yes(t, p, '2026-10-03'), () => step(t.a, '2026-10-03')];
      await Promise.all((first === 'owner' ? both : both.reverse()).map((f) => f()));
      expect([first, (await settled(t.a)).length, await owed(t, '2026-10-03').then((o) => o[0])]).toEqual([first, 2, 0]);
    }
  });

  test('a credit that something else stands for, or that is gone, records nothing', async () => {
    const t = await start();
    const tx = await credit(t, '2026-10-03', 5000);
    const record = (amountCents: number, transactionId: number) => on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents, day: '2026-10-03', transactionId }, at('2026-10-03')));
    expect(await record(5000, 99999)).toBeNull();
    expect(await settled(t.a)).toEqual([]);
    const { receiptId } = await receiptToShare(t.a, { day: '2026-10-03', cents: 5000 });
    await t.a.db.update(transactions).set({ receiptId }).where(eq(transactions.id, tx));
    expect(await record(5000, tx)).toBeNull();
    expect(await settled(t.a)).toEqual([]);
  });

  test('she owes 50 and sends 60: the 60 is recorded and linked, whatever the page asked for, and it is never offered again (G-6)', async () => {
    const t = await start();
    const tx = await credit(t, '2026-10-03', 6000);
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 5000, day: '2026-10-03', transactionId: tx }, at('2026-10-03')));
    expect([await settled(t.a), await payers(t.a)]).toEqual([[[6000, '2026-10-03', tx]], 1]);
    await syncBoth(t.a, t.b, t.carrier, at('2026-10-03'));
    expect(await owed(t, '2026-10-03')).toEqual([-1000, 1000]); // I owe her 10, which is true
    await buy(t, '2026-10-05', 10000);
    expect(await owed(t, '2026-10-05')).toEqual([4000, -4000]);
    expect(await proposals(t, '2026-10-05')).toEqual([]);
  });
});

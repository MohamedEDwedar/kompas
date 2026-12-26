import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { demoAffordView, demoAsked, demoSplit, type AffordFrame } from '@/data/demo/afford';
import { affordAnswer, yourShare, type AffordReady, type SplitChoice } from '@/engine/afford';
import { parseWhen } from '@/engine/affordText';
import { localizeText, tr } from '@/i18n';
import type { Lang } from '@/state/session';
import { affordLines, wishStatus } from '../affordLines';

// Every answer of the prototype is what the engine and the lines make of the demo, sentence by sentence and ink by ink: the frames and the app cannot drift apart.
const html = (file: string) => readFileSync(join(process.cwd(), 'prototype/parts/areas', file), 'utf8').replace(/\r/g, '');
const SHEETS = html('shell-sheets.html') + html('plan-sheets.html');
function drawn(id: string): { word: string; lines: { text: string; quiet: boolean }[] } {
  const at = SHEETS.indexOf(`id="${id}"`), sheet = SHEETS.slice(at, SHEETS.indexOf('class="sticky', at)), verdict = sheet.slice(sheet.indexOf('class="verdict"'));
  return {
    word: /<div class="word c-(\w+)">/.exec(verdict)?.[1] ?? '',
    lines: [...verdict.matchAll(/<p( class="ink-2")?>(.*?)<\/p>/g)].map((m) => ({ text: m[2], quiet: !!m[1] })),
  };
}
const TONE = { yes: 'fine', notYet: 'tight', no: 'over' } as const;
function answered(frame?: AffordFrame) {
  const asked = demoAsked(frame), when = parseWhen(asked.when ?? '', '2026-09-13');
  if (!when.understood) throw new Error('no day');
  const choice: SplitChoice | null = !asked.split ? null : asked.split === 'custom' ? { mode: 'custom', yourCents: asked.yourCents! } : { mode: asked.split };
  const v = demoAffordView(when.on, frame) as AffordReady, mine = yourShare(asked.amountCents, choice, demoSplit(frame));
  return { v, mine, r: affordAnswer(v, { yourCents: mine.cents, fullCents: asked.amountCents })! };
}

const FRAMES: (AffordFrame | undefined)[] = [undefined, 'later', 'notyet', 'since', 'plan', 'both', 'bill', 'income', 'short', 'no', 'noplan', 'day', 'nobalance', 'shared', 'shared-even', 'shared-own'];
test.each(FRAMES)('sh-afford-%s', (frame) => {
  const { v, mine, r } = answered(frame), want = drawn(`sh-afford${frame ? `-${frame}` : ''}`);
  expect(want.lines.length).toBeGreaterThan(0);
  expect(TONE[r.answer]).toBe(want.word);
  for (const lang of ['en', 'nl', 'ar'] as const) {
    expect(affordLines(r, { lang, today: v.today, day: v.day, fellBack: mine.fellBack })).toEqual(want.lines.map((l) => ({ ...l, text: lang === 'en' ? localizeText(l.text, 'en') : tr(l.text, lang) })));
  }
});

test('the two sheets of a wish', () => {
  const v = demoAffordView(null) as AffordReady, saving = demoAffordView(null, 'saving') as AffordReady;
  const en = (lines: { text: string; quiet: boolean }[]) => lines.map((l) => ({ ...l, text: localizeText(l.text, 'en') }));
  expect(affordLines(affordAnswer(v, { yourCents: 8000, fullCents: 8000 })!, { lang: 'en', today: v.today, day: v.day, brief: true })).toEqual(en(drawn('sh-decide').lines));
  const plan = saving.plans[0], r = affordAnswer(saving, { yourCents: 200000, fullCents: 200000, saving: plan })!;
  expect(affordLines(r, { lang: 'en', today: v.today, day: v.day, brief: true, savingCents: plan.monthlyCents })).toEqual(en(drawn('sh-decide-saving').lines));
});

describe('at the edges, where no frame is', () => {
  const v = demoAffordView(null) as AffordReady;
  const base = affordAnswer(v, { yourCents: 12000, fullCents: 12000 })!;
  const lines = (o: Partial<typeof base>, i: Partial<Parameters<typeof affordLines>[1]> = {}) => affordLines({ ...base, ...o }, { lang: 'en', today: v.today, day: v.day, ...i });
  const ink = (o: Partial<typeof base>, i?: Partial<Parameters<typeof affordLines>[1]>) => lines(o, i).filter((l) => !l.quiet).map((l) => l.text);
  const quiet = (o: Partial<typeof base>, i?: Partial<Parameters<typeof affordLines>[1]>) => lines(o, i).filter((l) => l.quiet).map((l) => l.text);
  const sum = (o: Partial<typeof base.sum>) => ({ sum: { ...base.sum, ...o } });
  const short = (day: string, cents: number, mostDay = day, mostCents = cents) => ({ answer: 'notYet' as const, reason: 'short' as const, fitsOn: '2026-09-24', short: { day, cents, mostDay, mostCents, beyondDueCents: 0 } });

  test('what is left: on the last day, nothing at all, less than a euro a day', () => {
    expect(ink(sum({ days: 1, perDayAfterCents: 599 }))).toEqual(['Then €5 for today.']);
    expect(ink(sum({ perDayAfterCents: 0 }))).toEqual(['Then nothing is left until payday.']);
    expect(ink(sum({ perDayAfterCents: 99 }))).toEqual(['Then nothing is left until payday.']);
    expect(ink({ ...sum({ perDayAfterCents: 0 }), period: { ...base.period, isLater: true } })[0]).toBe('Then nothing is left in that period.');
  });
  test('the pace: now, on a later day of this period, in a later one; the usual amount is rounded up, so it is always less than half', () => {
    const tight = { answer: 'notYet' as const, reason: 'tight' as const, budget: 'tight' as const, fitsOn: '2026-09-24', ...sum({ perDayAfterCents: 1535, usualPerDayCents: 3071 }) };
    expect(ink(tight)[1]).toBe('If you buy it now, €15 per day is left until payday, less than half of your usual €31.');
    expect(ink(tight, { day: '2026-09-19' })[1]).toBe('If you buy this, €15 per day is left until payday, less than half of your usual €31.');
    expect(ink({ ...tight, period: { ...base.period, isLater: true } })[1]).toBe('If you buy this, €15 per day is left in that period, less than half of your usual €31.');
    expect(ink({ ...tight, ...sum({ perDayAfterCents: 20 }) })[1]).toBe('If you buy it now, nothing is left until payday.');
  });
  test('short: from a day on, on one day, only in the last evening, and when that is today; a cent is a euro', () => {
    expect(ink(short('2026-09-20', 100, '2026-09-23', 8401))[1]).toBe('From 20 Sep you would be short on your accounts, by €85 on 23 Sep.');
    expect(ink(short('2026-09-13', 100, '2026-09-23', 8400))[1]).toBe('From today you would be short on your accounts, by €84 on 23 Sep.');
    expect(ink(short('2026-09-20', 8400))[1]).toBe('On 20 Sep you would be €84 short on your accounts.');
    expect(ink(short('2026-09-13', 8400))[1]).toBe('Today you would be €84 short on your accounts.');
    expect(ink(short('2026-09-23', 1))[1]).toBe('If you spend all that is left, you are €1 short on your accounts on 23 Sep.');
    expect(ink(short('2026-09-23', 1, '2026-09-23', 500))[1]).toBe('On 23 Sep you would be €5 short on your accounts.');
    expect(ink(short('2026-09-23', 100), { today: '2026-09-23', day: '2026-09-23' })[1]).toBe('If you spend all that is left, you are €1 short on your accounts today.');
  });
  test('short beside a saving plan, offered or its own: that is so when it is bought now, not on the day the plan is ready', () => {
    const plan = { perPeriodCents: 71500, periods: 7, lastCents: 71000, startsOn: '2026-09-24', readyOn: '2027-03-24' };
    const no = { ...short('2026-09-20', 8400, '2026-09-23', 60000), answer: 'no' as const, fitsOn: null, plan };
    expect(ink(no)).toEqual(['Save €715 a period from 24 Sep and you have it on 24 Mar.', 'If you buy it now, you are €600 short on your accounts on 23 Sep.']);
    expect(ink(no, { day: '2026-09-19' })[1]).toBe('If you buy this, you are €600 short on your accounts on 23 Sep.');
    expect(ink({ ...no, short: { day: '2026-09-13', cents: 100, mostDay: '2026-09-13', mostCents: 100, beyondDueCents: 0 } })[1]).toBe('If you buy it now, you are €1 short on your accounts today.');
    expect(ink(short('2026-09-20', 8400), { savingCents: 33400 })[1]).toBe('If you buy it now, you are €84 short on your accounts on 20 Sep.');
    const asked = [{}, { day: '2026-09-19' }, { today: '2026-09-23', day: '2026-09-23' }];
    expect(asked.map((i) => ink(no, { ...i, lang: 'nl' })[1])).toEqual(['Als je het nu koopt, kom je op 23 sep € 600 tekort op je rekeningen.', 'Als je dit koopt, kom je op 23 sep € 600 tekort op je rekeningen.', 'Als je het nu koopt, kom je vandaag € 600 tekort op je rekeningen.']);
    for (const i of asked) expect(ink(no, { ...i, lang: 'ar' })[1]).toMatch(/^إذا اشتريته.*ستنقصك/);
  });
  test('two reasons and more: the accounts, then the plan that is in the way, the Buffer, the pace; one stands in ink', () => {
    const all = { ...short('2026-09-20', 8400), answer: 'no' as const, fitsOn: null, reason: 'buffer_low' as const, budget: 'tight' as const, blockedBy: { name: 'Rome', cents: 33000 } };
    expect(ink(all)).toEqual(['Kompas found no saving plan that fits.', 'On 20 Sep you would be €84 short on your accounts.']);
    expect(ink({ ...all, budget: 'fits', blockedBy: null })).toEqual(['On 20 Sep you would be €84 short on your accounts.']); // only the accounts are in the way
    expect(quiet(all).slice(0, 3)).toEqual(['You are putting €330 a period aside for Rome.', 'It would take your Buffer below one month of fixed costs.', 'If you buy it now, €17 per day is left until payday, less than half of your usual €31.']);
    expect(ink({ ...all, short: null })).toEqual(['Kompas found no saving plan that fits.', 'You are putting €330 a period aside for Rome.']);
  });
  test('what no row of Due shows, the largest three', () => {
    const heldBack = [
      { day: '2026-09-13', cents: 100000, returns: false, kind: 'unseen' as const, name: 'Huur', on: '2026-09-11' }, { day: '2026-09-13', cents: 66800, returns: false, kind: 'plan' as const, name: 'Rome', planId: 1 },
      { day: '2026-09-13', cents: 20000, returns: false, kind: 'owed' as const, name: 'Sara' }, { day: '2026-09-13', cents: 100, returns: false, kind: 'booked' as const },
    ];
    expect(quiet({ ...short('2026-09-20', 8400), heldBack })).toEqual(['Left to spend has room for this, but the money is not on your accounts.',
      'Rent of 11 Sep is not seen on your bank yet, so it still comes off.', '€668.00 is put aside for Rome, so it comes off.', 'You still owe Sara €200.00, so it still comes off.',
    ]);
    expect(quiet({ ...short('2026-09-20', 8400), heldBack: heldBack.slice(3) })[1]).toBe('€1.00 was paid after the day of your balance, so it comes off.');
    const savings = [{ day: '2026-09-13', cents: 25000, returns: false, kind: 'savings' as const }]; // C-60
    expect(quiet({ ...short('2026-09-20', 8400), heldBack: savings })[1]).toBe('€250.00 has yet to go to savings, so it comes off.');
    expect(quiet({ ...short('2026-09-20', 8400), heldBack: savings }, { lang: 'nl' })[1]).toMatch(/moet nog naar sparen en gaat er dus af\.$/);
    expect(quiet({ ...short('2026-09-20', 8400), heldBack: savings }, { lang: 'ar' })[1]).toMatch(/^لم يُنقل .* بعد إلى الادخار، لذلك يُخصم\.$/);
  });
  test('a plan of one period, and one whose last amount has cents', () => {
    const plan = { perPeriodCents: 80000, periods: 1, lastCents: 79950, startsOn: '2026-10-24', readyOn: '2026-10-24' };
    const no = { answer: 'no' as const, reason: 'below_zero' as const, budget: 'below_zero' as const };
    expect(ink({ ...no, plan })).toEqual(['Put €800 aside on 24 Oct and you have it.']);
    expect(quiet({ ...no, plan: { ...plan, perPeriodCents: 40000, periods: 2, lastCents: 39801, readyOn: '2026-11-24' } })[0]).toBe('The last time €399 is enough.');
    expect(quiet({ ...no, plan: { ...plan, perPeriodCents: 40000, periods: 2, lastCents: 39901, readyOn: '2026-11-24' } })[0]).not.toMatch(/last time/);
  });
  test('its own plan: what is put aside, and a later shortage that is not there without the thing', () => {
    const r = { savedCents: 167000, fullCents: 200000, ...sum({ thisCents: 33000 }), laterShort: { day: '2026-10-20', cents: 1, mostCents: 8500, mostDay: '2026-10-23', beyondDueCents: 0 } };
    expect(quiet(r)).toEqual(expect.arrayContaining(['€1,670.00 is put aside for this already.', 'On 23 Oct you would be €85 short on your accounts.']));
  });
  test('the bank: read by itself, a balance nobody knows, a day nobody knows', () => {
    expect(quiet({ since: { day: '2026-09-10', cents: 6142, account: 'ABN AMRO', connected: true } })[0]).toBe('ABN AMRO was last updated on 10 Sep: €61.42 is counted as spent since.');
    expect(quiet({ noBalance: ['bunq'] })).toContain('The balance of bunq is not known, so it is not counted.');
    expect(quiet({ balanceAsOf: null })).toContain('The day of your balance is not known.');
    expect(quiet({ balanceAsOf: '2026-09-11' })).toContain('Your balance is from 11 Sep.');
    expect(quiet({ balanceAsOf: '2026-09-12' }).join()).not.toMatch(/balance/);
  });
  test('Left to spend below zero already; more than three names', () => {
    expect(quiet({ answer: 'notYet', reason: 'below_zero', budget: 'below_zero', ...sum({ leftCents: -8410 }) })[0]).toBe('Left to spend is already €84.10 below zero.');
    const takenOff = [1, 2, 3, 4, 5].map((n) => ({ label: `B${n}`, amountCents: n * 100 }));
    expect(quiet({ takenOff })).toContain('Already taken off, still to pay before payday: €15.00 (B5, B4, B3, +2)');
    expect(quiet({ unknown: ['Water', 'Gas', 'Riverty', 'X'] })).toContain('Not counted, because the amount or the day is not known: Water, Gas, Riverty, +1');
  });
});

describe('what a wish says in the list', () => {
  const v = demoAffordView(null) as AffordReady, saving = demoAffordView(null, 'saving') as AffordReady;
  const w = (amountCents: number, o: { yourCents?: number; goalId?: number } = {}) => ({ amountCents, yourCents: o.yourCents ?? null, goalId: o.goalId ?? null });
  test('the rows of the two frames, in the three languages', () => {
    const rows = [...html('plan-screens.html').matchAll(/id="s-plan-wishlist(-saving)?"[\s\S]*?<\/section>/g)].map((m) => [...m[0].matchAll(/<div class="l2">(?:<span class="c-(\w+)">)?(.*?)<\//g)].map((x) => ({ text: x[2], tone: x[1] ?? 'ink-2' })));
    expect(rows.map((x) => x.length)).toEqual([4, 2]);
    const got = (lang: Lang) => [[8000, 24900, 2500, 3000].map((c) => wishStatus(w(c), v, lang)), [wishStatus(w(200000, { goalId: 90 }), saving, lang), wishStatus(w(600000), saving, lang)]];
    for (const lang of ['en', 'nl', 'ar'] as const) expect(got(lang)).toEqual(rows.map((r) => r.map((x) => ({ ...x, text: lang === 'en' ? localizeText(x.text, 'en') : tr(x.text, lang) }))));
  });
  test('your part is what counts; without its plan a wish is judged as any other; the income that is not in; no answer', () => {
    expect(wishStatus(w(24000, { yourCents: 12000 }), v, 'en')).toEqual({ text: 'Fits now', tone: 'fine' });
    expect(wishStatus(w(200000, { goalId: 90 }), v, 'en')).toEqual({ text: 'Not in sight yet', tone: 'ink-2' });
    expect(wishStatus(w(12000), demoAffordView(null, 'income') as AffordReady, 'en')).toEqual({ text: 'Your income for this period is not in yet.', tone: 'ink-2' });
    expect(wishStatus(w(0), v, 'en')).toBeNull();
  });
  test('a plan that is ready says no more when it was', () => {
    const late = { ...saving, plans: [{ ...saving.plans[0], startsOn: '2026-04-24', deadline: '2026-09-01', targetCents: 1000 }] };
    expect(wishStatus(w(500000, { goalId: 90 }), late, 'en')?.text).toBe('Not in sight yet');
  });
});

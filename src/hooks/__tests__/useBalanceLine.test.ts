import { balanceLineModel, balanceSentences } from '../useBalanceLine';
import type { BalanceView } from '@/sharing/settle';

type Row = { memberId: string; name: string; cents: number };
const row = (name: string, cents: number): Row => ({ memberId: name, name, cents });
/** A household in which something was shared since 1 September. */
const view = (rows: Row[], over: Partial<BalanceView> = {}) => ({ rows, netted: false, balanceCents: rows.reduce((a, r) => a + r.cents, 0), sinceDay: '2026-09-01', settled: [], fixed: [], proposals: [], ...over }) as unknown as BalanceView;
const line = (v: BalanceView | null, lang: 'en' | 'nl' | 'ar' = 'en') => balanceLineModel(v, lang);

describe('the line with who owes whom (Today, the Plan hub, Settings)', () => {
  test('one open balance is one sentence with the amount inside it', () => {
    expect(line(view([row('Sara', 8640)]))).toEqual({ kind: 'owed', text: '⁨Sara⁩ owes you €86.40' });
    expect(line(view([row('Sara', -8640)]))).toEqual({ kind: 'owe', text: 'You owe ⁨Sara⁩ €86.40' });
    expect(line(view([row('Sara', -8640)]), 'nl')?.text).toBe('Je bent ⁨Sara⁩ € 86,40 schuldig');
    expect(line(view([row('Sara', 8640)]), 'ar')?.text).toMatch(/^لك عند ⁨Sara⁩ مبلغ ⁦/);
  });
  test('square, also with three members: even, and never a zero amount', () => {
    expect(line(view([row('Sara', 0)]))).toEqual({ kind: 'even', text: "You're even" });
    expect(line(view([row('Sara', 0), row('Cas', 0)], { netted: true }))).toEqual({ kind: 'even', text: "You're even" });
  });
  test('three members, or one who left and still owes next to an active one: the net, and no single name', () => {
    expect(line(view([row('Sara', 2000), row('Cas', 5000)]))).toEqual({ kind: 'net', text: 'Net balance', cents: 7000 });
    expect(line(view([row('Sara', -2000), row('Cas', 0)], { netted: true }))).toEqual({ kind: 'net', text: 'Net balance', cents: -2000 });
  });
  test('a member who left square beside the one who owes: the one who owes is named', () => {
    expect(line(view([row('Cas', 0), row('Sara', 8640)]))).toMatchObject({ kind: 'owed' });
  });
  test('no household, or a household in which nothing was shared or settled up: nothing', () => {
    expect(line(null)).toBeNull();
    expect(line(view([row('Sara', 0)], { sinceDay: null }))).toBeNull();
    expect(line(view([row('Sara', -500)], { sinceDay: null, settled: [{}] as never }))).toMatchObject({ kind: 'owe' }); // only a settle-up
    expect(line(view([row('Sara', 0)], { sinceDay: null, fixed: [{}] as never }))).toMatchObject({ kind: 'even' }); // shared, its first bill is still to come
  });
  test('what the dialogs start with: a sentence for each member with a balance, none when square', () => {
    expect(balanceSentences(view([row('Sara', 2000), row('Bo', 0), row('Cas', -5000)], { netted: true }), 'en')).toEqual(['⁨Sara⁩ owes you €20.00', 'You owe ⁨Cas⁩ €50.00']);
    expect(balanceSentences(view([row('Sara', 0)]), 'en')).toEqual([]);
    expect(balanceSentences(null, 'en')).toEqual([]);
  });
});

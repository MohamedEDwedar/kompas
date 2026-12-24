import { actionsOf, inboxRows } from '../useInbox';
import { states } from '@/data/demo/states';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import type { AlertRow } from '@/data/repos/alerts';

const row = (kind: string, readAt: string | null = null) => ({ kind, readAt, payloadJson: '{"commitmentId":1}' }) as never;
test('the three new questions get their own buttons, only while unread', () => {
  expect(actionsOf(row('commitment_missing'), 'en').map((a) => [a.label, a.yes])).toEqual([['Yes, end it', true], ['No, wait', false]]);
  expect(actionsOf(row('commitment_price_rise'), 'en').map((a) => [a.label, a.yes])).toEqual([['Update amount', true]]);
  expect(actionsOf(row('budget_alert'), 'en')).toEqual([]);
  expect(actionsOf(row('commitment_missing', '2026-10-05T10:00:00Z'), 'en')).toEqual([]);
});

// The demo frames of Task 5 (?state=missing, priceRise, budget): their own rows only, with the real copy and buttons.
const demoRows = (state: 'missing' | 'price-rise' | 'budget') =>
  inboxRows((states[state](fixture).alerts ?? []).map((a) => ({ ...a, tone: a.severity === 'warn' ? 'warn' : 'default', readAt: null, scheduledFor: null }) as unknown as AlertRow), { now: DEMO_NOW, lang: 'en', demo: true })
    .map((r) => [r.title, r.body, r.time, r.tone, r.link, r.actions.map((x) => x.label)]);

test('demo: the missing-payment and price-rise questions show their buttons', () => {
  expect(demoRows('missing')).toEqual([['Netflix did not come through', 'Cancelled?', '09:10', 'default', null, ['Yes, end it', 'No, wait']]]);
  expect(demoRows('price-rise')).toEqual([['Netflix went from € 13,99 to € 15,99'.replace('€ 13,99', '€13.99').replace('€ 15,99', '€15.99'), 'Update the fixed cost to the new amount.', '09:10', 'default', null, ['Update amount']]]);
});

test('demo: the three budget alerts, only the used one in the warn tone', () => {
  const link = '/money/category/boodschappen';
  expect(demoRows('budget')).toEqual([
    ['Groceries is at 80 % of its budget', '€320 of €400 spent.', '09:10', 'default', link, []],
    ['Groceries is at 95 % of its budget', '€380 of €400 spent.', '09:05', 'default', link, []],
    ['Groceries has used its budget', '€400 of €400 spent.', '09:00', 'warn', link, []],
  ]);
});

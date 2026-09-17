import { t, tr, dirOf, ruleCount } from '../index';
import * as compose from '../compose';
const { toConfirm } = compose;
import patterns from '@i18n/patterns.json';

test('t returns the language text by id', () => {
  expect(t('vandaag', 'en')).toBe('Today');
  expect(t('vandaag', 'nl')).toBe('Vandaag');
  expect(t('vandaag', 'ar')).not.toBe('Vandaag');
});
test('t falls back to Dutch, then to the id', () => {
  expect(t('no-such-id', 'en')).toBe('no-such-id');
});
test('tr translates a composed sentence through patterns', () => {
  expect(tr('3 te bevestigen', 'en')).toBe('3 to confirm');
  expect(tr('3 te bevestigen', 'nl')).toBe('3 te bevestigen');
  expect(tr('gezien 3×, laatste 11 sep', 'en')).toBe('seen 3×, last 11 Sep');
});
test('tr translates an exact dictionary value', () => {
  expect(tr('Vrij te besteden', 'en')).toBe('Safe to spend');
});
test('composers are thin', () => {
  expect(toConfirm(3, 'en')).toBe('3 to confirm');
});
test('direction', () => { expect(dirOf('ar')).toBe('rtl'); expect(dirOf('nl')).toBe('ltr'); });
test('tr skips "(function)"-sentinel rules and falls through to the token pass', () => {
  expect(tr('11 sep', 'en')).toBe('11 Sep');
  expect(tr('11 sep', 'ar')).not.toContain('(function)');
});
test('rules whose en/ar is the "(function)" sentinel are excluded from the compiled rule set', () => {
  const expected = (patterns as { en: unknown; ar: unknown }[]).filter(
    (p) => p.en !== '(function)' && p.ar !== '(function)'
  ).length;
  expect(ruleCount()).toBe(expected);
});
test('tr matches rules against the Dutch text, not pre-tokenised text', () => {
  expect(tr('Som 5 ≠ totaal 10', 'en')).toBe('Sum 5 ≠ total 10');
  expect(tr('Som 5 ≠ totaal 10', 'ar')).not.toMatch(/Som|totaal/);
});

// One line per composed family found by the string audit (docs/superpowers/strings-audit.md).
// Each asserts the English a *non-demo* number produces, so a missing or shadowed pattern fails.
test.each([
  [compose.itemCount(7), '7 items'],
  [compose.receiptCount(1), '1 receipt'],
  [compose.receiptCount(5), '5 receipts'],
  [compose.receiptsToCheck(1), '1 receipt to check'],
  [compose.receiptsToCheck(3), '3 receipts to check'],
  [compose.wishesToDecide(1), '1 wish to decide'],
  [compose.wishesToDecide(2), '2 wishes to decide'],
  [compose.visits(1), '1 visit'],
  [compose.visits(6), '6 visits'],
  [compose.orders(8), '8 orders'],
  [compose.senders(3), '3 senders'],
  [compose.sendersFound(3), '3 senders found'],
  [compose.aliases(4), '4 aliases'],
  [compose.viewAll(22), 'View all 22'],
  [compose.fixedCostsToConfirm(5), '5 fixed costs to confirm'],
  [compose.uncategorised(9), '9 transactions without a category'],
  [compose.notSeenPeriods(3), 'not seen for 3 periods'],
  [compose.dayOfCycle(4, 30), 'day 4 of 30'],
  [compose.stepOf(2, 4), 'Step 2 of 4'],
  [compose.daysLeft(5), '5 more days'],
  [compose.daysAgo(6), '6 days ago'],
  [compose.expiresInDays(8), 'expires in 8 days'],
  [compose.decideInDays(9), 'Decide in 9 days'],
  [compose.decideInDays(9, true), 'decide in 9 days'],
  [compose.daysToPaydayCovered(6), '6 days to payday. Fixed costs are covered.'],
  [compose.perDayUntilPayday('€ 18', 9), '€ 18 per day, 9 days to payday'],
  [compose.updatedAt('09:41'), 'updated 09:41'],
  [compose.tabBadge('Te controleren', 7), 'To check · 7'],
  [compose.tabBadge('Actief', 3), 'Active · 3'],
  [compose.tabBadge('Voorgesteld', 5), 'Proposed · 5'],
  [compose.tabBadge('Geblokkeerd', 2), 'Blocked · 2'],
  [compose.tabBadge('Vaste lasten', 9), 'Fixed costs · 9'],
  [compose.confirmAllHighConfidence(4), 'Confirm all with high confidence (4)'],
  [compose.inboxUnread(5), 'Inbox, 5 unread'],
  [compose.moreItems(12), '… 12 more'],
  [compose.toConfirm(4), '4 to confirm'],
  [compose.seenTimes(5, '11 sep'), 'seen 5×, last 11 Sep'],
])('composed family translates with a fresh number: %s', (got, want) => {
  expect(got).toBe(want);
});

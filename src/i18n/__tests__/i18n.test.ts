import { t, tr, dirOf, ruleCount, isolateAmounts } from '../index';
import * as compose from '../compose';
import patterns from '@i18n/legacy-patterns.json'; // English first bridge: tr()'s Dutch-source rules until Task 3
import en from '@i18n/en.json';
import ar from '@i18n/ar.json';

const { toConfirm } = compose;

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
// Triage #10: these ids are real EN and AR entries (not a Dutch fallback that happens to read the same).
test.each(['plan', 'sneakers', 'sneakers-eur-80', 'klarna', 'kompas', 'inbox', 'chat', 'check'])('%s has its own en and ar entry', (id) => {
  expect(en).toHaveProperty([id]);
  expect(ar).toHaveProperty([id]);
});
test('Klarna is a brand id, the same text in every language', () => {
  expect([t('klarna', 'nl'), t('klarna', 'en'), t('klarna', 'ar')]).toEqual(['Klarna', 'Klarna', 'Klarna']);
});
test('tr translates an exact dictionary value', () => {
  expect(tr('Vrij te besteden', 'en')).toBe('Safe to spend');
});
test('composers are thin', () => {
  expect(toConfirm(3, 'en')).toBe('3 to confirm');
});
test('isolateAmounts is idempotent: a second pass never nests isolates', () => {
  for (const x of ['van € 480', '+ € 120', 'من € 480 و − € 6', 'أنت € 84 تحت الصفر']) {
    const once = isolateAmounts(x, 'ar');
    expect(isolateAmounts(once, 'ar')).toBe(once);
  }
  expect(isolateAmounts('⁦+ € 120⁩', 'ar')).toBe('⁦+ € 120⁩');
  expect(tr(tr('van € 480', 'ar'), 'ar')).toBe(tr('van € 480', 'ar'));
  expect(isolateAmounts('+ € 6', 'ar')).toBe('⁦+ € 6⁩');
});
// Review I1: a sign carries its space into the isolate, a bare space before € does not — taking it drew
// the space on the isolate's far side in RTL, so the amount touched the word before it ("€ 480من").
test('the amount isolate leaves the space before an unsigned amount outside', () => {
  expect(isolateAmounts('من € 480', 'ar')).toBe('من ⁦€ 480⁩');
  expect(isolateAmounts('Nibud € 420', 'ar')).toBe('Nibud ⁦€ 420⁩');
  expect(isolateAmounts('من € 480 و − € 6', 'ar')).toBe('من ⁦€ 480⁩ و ⁦− € 6⁩');
  expect(isolateAmounts('€ 312', 'ar')).toBe('⁦€ 312⁩');
});
test('direction', () => { expect(dirOf('ar')).toBe('rtl'); expect(dirOf('nl')).toBe('ltr'); });
test('tr skips "(function)"-sentinel rules and falls through to the token pass', () => {
  expect(tr('11 sep', 'en')).toBe('11 Sep');
  expect(tr('11 sep', 'ar')).toBe('11 سبتمبر');
  expect(tr("sep '26", 'ar')).toBe("سبتمبر '26");
  expect(tr("sep '26", 'en')).toBe("Sep '26");
  expect(tr('sep', 'ar')).toBe('سبت'); // bare abbreviation (chart axis) stays short
});
// review fix-round-1 (task-3): extract.mjs's id-dedup used to silently drop the prototype's capitalised
// "E-mail" entry (design/strings.json's slug() folds case, so "e-mail" and "E-mail" both slug to
// "e-mail" — see extract.mjs's comment for the full bug). Pinned here so a future prototype/extractor
// edit that reshuffles these two ids' order fails a test immediately instead of silently drifting.
test('the "e-mail" / "E-mail" case-fold collision keeps two separate, correct ids', () => {
  expect(t('e-mail', 'en')).toBe('e-mail'); // the lowercase chip label (TransactionRow, TransactionDetail)
  expect(t('e-mail', 'nl')).toBe('e-mail');
  expect(t('e-mail', 'ar')).toBe('بريد');
  expect(t('e-mail-2', 'en')).toBe('E-mail'); // the capitalised hub-row/screen-title text
  expect(t('e-mail-2', 'nl')).toBe('E-mail');
  expect(t('e-mail-2', 'ar')).toBe('البريد الإلكتروني');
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

// One row per composed family found by the string audit (docs/superpowers/strings-audit.md).
// Each asserts the English a *non-demo* number produces, so a missing or shadowed pattern
// fails. The composer runs inside the callback so a throw is reported against its own row.
test.each([
  ['itemCount', () => compose.itemCount(7, 'en'), '7 items'],
  ['receiptCount 1', () => compose.receiptCount(1, 'en'), '1 receipt'],
  ['receiptCount 5', () => compose.receiptCount(5, 'en'), '5 receipts'],
  ['receiptsToCheck 1', () => compose.receiptsToCheck(1, 'en'), '1 receipt to check'],
  ['receiptsToCheck 3', () => compose.receiptsToCheck(3, 'en'), '3 receipts to check'],
  ['receiptsToCheck 12', () => compose.receiptsToCheck(12, 'en'), '12 receipts to check'],
  ['wishesToDecide 1', () => compose.wishesToDecide(1, 'en'), '1 wish to decide'],
  ['wishesToDecide 2', () => compose.wishesToDecide(2, 'en'), '2 wishes to decide'],
  ['visits 1', () => compose.visits(1, 'en'), '1 visit'],
  ['visits 6', () => compose.visits(6, 'en'), '6 visits'],
  ['orders', () => compose.orders(8, 'en'), '8 orders'],
  ['senders 3', () => compose.senders(3, 'en'), '3 senders'],
  ['senders 15', () => compose.senders(15, 'en'), '15 senders'],
  ['sendersFound', () => compose.sendersFound(3, 'en'), '3 senders found'],
  ['aliases 4', () => compose.aliases(4, 'en'), '4 aliases'],
  ['aliases 15', () => compose.aliases(15, 'en'), '15 aliases'],
  ['viewAll', () => compose.viewAll(22, 'en'), 'View all 22'],
  ['fixedCostsToConfirm', () => compose.fixedCostsToConfirm(5, 'en'), '5 fixed costs to confirm'],
  ['uncategorised', () => compose.uncategorised(9, 'en'), '9 transactions without a category'],
  ['notSeenPeriods', () => compose.notSeenPeriods(3, 'en'), 'not seen for 3 periods'],
  ['dayOfCycle', () => compose.dayOfCycle(4, 30, 'en'), 'day 4 of 30'],
  ['stepOf', () => compose.stepOf(2, 4, 'en'), 'Step 2 of 4'],
  ['daysLeft 3', () => compose.daysLeft(3, 'en'), '3 more days'],
  ['daysLeft 11', () => compose.daysLeft(11, 'en'), '11 more days'],
  ['daysAgo 4', () => compose.daysAgo(4, 'en'), '4 days ago'],
  ['daysAgo 12', () => compose.daysAgo(12, 'en'), '12 days ago'],
  ['expiresInDays', () => compose.expiresInDays(8, 'en'), 'expires in 8 days'],
  ['decideInDays', () => compose.decideInDays(9, false, 'en'), 'Decide in 9 days'],
  ['decideInDays lower', () => compose.decideInDays(9, true, 'en'), 'decide in 9 days'],
  ['daysToPaydayCovered', () => compose.daysToPaydayCovered(6, 'en'), '6 days to payday. Fixed costs are covered.'],
  ['perDayUntilPayday', () => compose.perDayUntilPayday('€ 18', 9, 'en'), '€ 18 per day, 9 days to payday'],
  ['updatedAt', () => compose.updatedAt('09:41', 'en'), 'updated 09:41'],
  ['tabBadge Te controleren', () => compose.tabBadge('Te controleren', 7, 'en'), 'To check · 7'],
  ['tabBadge Actief', () => compose.tabBadge('Actief', 3, 'en'), 'Active · 3'],
  ['tabBadge Voorgesteld', () => compose.tabBadge('Voorgesteld', 5, 'en'), 'Proposed · 5'],
  ['tabBadge Geblokkeerd', () => compose.tabBadge('Geblokkeerd', 2, 'en'), 'Blocked · 2'],
  ['tabBadge E-mail', () => compose.tabBadge('E-mail', 4, 'en'), 'E-mail · 4'],
  ['tabBadge Vaste lasten', () => compose.tabBadge('Vaste lasten', 9, 'en'), 'Fixed costs · 9'],
  ['confirmAllHighConfidence', () => compose.confirmAllHighConfidence(4, 'en'), 'Confirm all with high confidence (4)'],
  ['inboxUnread', () => compose.inboxUnread(5, 'en'), 'Inbox, 5 unread'],
  ['moreItems', () => compose.moreItems(12, 'en'), '… 12 more'],
  ['toConfirm', () => compose.toConfirm(4, 'en'), '4 to confirm'],
  ['seenTimes', () => compose.seenTimes(5, '11 sep', 'en'), 'seen 5×, last 11 Sep'],
  ['rulerLabel over', () => compose.rulerLabel('Uit eten', 96, 90, 'over', 'en'), 'Eating out, 96 of 90 euro, over'],
  ['rulerLabel fine', () => compose.rulerLabel('Boodschappen', 312, 400, 'fine', 'en'), 'Groceries, 312 of 400 euro, on track'],
  ['fixedCostLabel', () => compose.fixedCostLabel('Huur', 'en'), 'fixed cost Rent'],
  ['expectedOn', () => compose.expectedOn('24 sep', 'en'), 'expected 24 Sep'],
  ['accountsCount with day', () => compose.accountsCount(2, 'gisteren', 'en'), 'yesterday · 2 accounts'],
  ['paydayOn', () => compose.paydayOn('24 sep', 'en'), 'payday 24 Sep'],
  ['belowZero', () => compose.belowZero(8410, 'en'), 'You are € 84 below zero this period'],
  ['notUpdatedSince', () => compose.notUpdatedSince(3, 'en'), 'not updated for 3 days'],
  ['shortfall', () => compose.shortfall(21000, 'en'), '€ 210 short'],
  ['fixedCostsCount', () => compose.fixedCostsCount(3, 'en'), '3 fixed costs'],
  ['commitmentDue', () => compose.commitmentDue('Huur', '24 sep', 'en'), 'Rent, 24 Sep'],
  ['daysOfAllowance', () => compose.daysOfAllowance(2.13, 'en'), "That's 2,13 days of your daily budget."],
  ['daysOfAllowance whole', () => compose.daysOfAllowance(3, 'en'), "That's 3 days of your daily budget."],
  ['thenPerDay', () => compose.thenPerDay('€ 30', 'en'), 'Then € 30 per day until payday.'],
  ['thenBelowZero', () => compose.thenBelowZero('€ 88', 'en'), "You'd then be € 88 below zero this period."],
  ['categoryAfter', () => compose.categoryAfter('Kleding', '€ 176', '€ 150', 'en'), 'Clothing would then be at € 176 of € 150.'],
  ['perDayDays 11 (demo)', () => compose.perDayDays(11, 'en'), 'Per day, 11 days'],
  ['dayOrdinal 24 (demo)', () => compose.dayOrdinal(24, 'en'), '24th'],
  ['receiptItems (demo)', () => compose.receiptItems('Albert Heijn', 14, 'en'), 'Albert Heijn, 14 items'],
  ['receiptItems (alt)', () => compose.receiptItems('Jumbo', 8, 'en'), 'Jumbo, 8 items'],
  ['receiptSource (demo)', () => compose.receiptSource('23 aug', 'foto', 'en'), '23 Aug · photo'],
  ['receiptSource (demo 2)', () => compose.receiptSource('26 aug', 'Lidl Plus', 'en'), '26 Aug · Lidl Plus'],
  ['receiptsNear (demo)', () => compose.receiptsNear(3, '24 aug', 'en'), 'Receipts without a transaction, ± 3 days around 24 Aug'],
  ['partOfFixedCost (demo)', () => compose.partOfFixedCost('Huur', 'en'), 'Part of fixed cost: Rent'],
  ['applyToEarlier (demo)', () => compose.applyToEarlier(14, 'Albert Heijn', 'en'), 'Also apply to 14 earlier Albert Heijn transactions'],
  ['categorySaved (demo)', () => compose.categorySaved('Boodschappen', 14, 'en'), 'Category Groceries saved, also applied to 14 earlier transactions'],
  ['categorySaved (alt)', () => compose.categorySaved('Kleding', 2, 'en'), 'Category Clothing saved, also applied to 2 earlier transactions'],
  ['itemsDisappear (demo)', () => compose.itemsDisappear(14, 'en'), 'The 14 items disappear from your insights. The transaction stays.'],
  ['linkedTo (demo)', () => compose.linkedTo('Lidl', 3418, 'gisteren', 'en'), 'Linked to: Lidl € 34,18 yesterday'],
  ['itemSumOk', () => compose.itemSumOk(3418, 'en'), 'Item sum € 34,18 ✓'],
  ['itemSumMismatch', () => compose.itemSumMismatch(3368, 3418, 'en'), 'Sum € 33,68 ≠ total € 34,18'],
  ['tapItemToCorrect', () => compose.tapItemToCorrect('en'), '· tap an item to correct'],
  ['receiptSavedLinked (demo)', () => compose.receiptSavedLinked('Lidl', 3418, 'en'), 'Receipt saved, linked to Lidl € 34,18'],
  ['receiptSavedLinked (alt)', () => compose.receiptSavedLinked('Albert Heijn', 6742, 'en'), 'Receipt saved, linked to Albert Heijn € 67,42'],
  ['alsoAppliedToEarlier 1', () => compose.alsoAppliedToEarlier(1, 'en'), 'Also applied to 1 earlier item with the same name.'],
  ['opensInBrowser (demo)', () => compose.opensInBrowser('ABN AMRO', 'en'), 'Opens ABN AMRO in the browser'],
  ['opensInBrowser (alt)', () => compose.opensInBrowser('ING', 'en'), 'Opens ING in the browser'],
  ['consentValidUntil (demo)', () => compose.consentValidUntil('2027-03-12', 'en'), 'Consent valid until 12 Mar 2027'],
  ['consentValidUntil (alt)', () => compose.consentValidUntil('2027-01-05T00:00:00+00:00', 'en'), 'Consent valid until 5 Jan 2027'],
  ['alsoAppliedToEarlier (demo)', () => compose.alsoAppliedToEarlier(3, 'en'), 'Also applied to 3 earlier items with the same name.'],
  ['alsoAppliedToEarlier (alt)', () => compose.alsoAppliedToEarlier(12, 'en'), 'Also applied to 12 earlier items with the same name.'],
  ['weekRange (demo)', () => compose.weekRange('7', '13 sep', 'en'), '7 – 13 Sep'],
  ['ofAmount', () => compose.ofAmount('€ 218', '€ 253', 'en'), '€ 218 of € 253'],
  ['klarnaPlan (demo)', () => compose.klarnaPlan(3, 3433, '5 okt', 'en'), '3 × € 34,33 · next 5 Oct'],
  ['klarnaPlan (alt)', () => compose.klarnaPlan(4, 1250, '12 nov', 'en'), '4 × € 12,50 · next 12 Nov'],
  ['klarnaPlan nl', () => compose.klarnaPlan(4, 1250, '12 nov', 'nl'), '4 × € 12,50 · volgende 12 nov'],
  ['toBank (demo)', () => compose.toBank('ING', 'en'), 'To ING'],
  ['toBank (alt)', () => compose.toBank('Rabobank', 'en'), 'To Rabobank'],
  ['consentBody (demo)', () => compose.consentBody('ING', 'en'), 'You sign in at ING in the browser. Kompas only sees the accounts you choose there, 180 days.'],
  ['disconnectBank (demo)', () => compose.disconnectBank('ABN AMRO', 'en'), 'Disconnect ABN AMRO?'],
  ['bankLinked (demo)', () => compose.bankLinked('ING', 1, 'en'), 'ING connected, 1 account'],
  ['accountLine (demo)', () => compose.accountLine('NL•• •••• 1234', '14:02', 181240, undefined, 'en'), 'NL•• •••• 1234 · updated 14:02 · € 1.812,40'],
  ['accountLine with goal (demo)', () => compose.accountLine('NL•• •••• 5678', '14:02', 96000, 'Buffer', 'en'), 'NL•• •••• 5678 · updated 14:02 · € 960,00 · target Buffer'],
  ['expectedCategory (demo)', () => compose.expectedCategory('Boodschappen', 'Koffie & snacks', 'en'), 'Groceries → expected Coffee & snacks'],
  ['expectedCategory (alt)', () => compose.expectedCategory('Overig', 'Vervoer', 'en'), 'Other → expected Transport'],
  ['restoreBody (demo)', () => compose.restoreBody('gisteren 14:00', 'en'), 'This replaces all data on this phone with the backup from yesterday 14:00.'],
  ['restoreBodyFile (renamed backup)', () => compose.restoreBodyFile('mijn-kompas.enc', 'en'), 'This replaces all data on this phone with the backup file mijn-kompas.enc.'],
  ['paceWord tight (CategoryTile chip)', () => compose.paceWord('tight', 'en'), 'ahead of pace'],
  ['nibudProfileLine', () => compose.nibudProfileLine('single', '2000-2750', 'en'), 'Nibud: single, € 2.000–2.750'],
  ['apiKeyFor (demo)', () => compose.apiKeyFor('DeepSeek', 'en'), 'API key (DeepSeek)'],
  ['wishTitle (demo)', () => compose.wishTitle('Sneakers', 8000, 'en'), 'Sneakers · € 80'],
  ['parkedOn (demo)', () => compose.parkedOn('6 sep', 'en'), 'Parked on 6 Sep'],
  ['moreDaysUntil (demo)', () => compose.moreDaysUntil(7, '20 sep', 'en'), '7 more days, until 20 Sep'],
  ['addSender (demo)', () => compose.addSender('bol.com', 'en'), 'Add sender? bol.com'],
  ['savingsAccount (demo)', () => compose.savingsAccount('NL•• 5678', 'en'), 'Savings account NL•• 5678'],
  ['amountOn next (demo)', () => compose.amountOn('€ 103,00', '5 okt', 'en'), '€ 103,00 · 5 Oct'],
  ['amountOn last (demo)', () => compose.amountOn('€ 103,00', '5 sep', 'en'), '€ 103,00 · 5 Sep'],
  // Stage D2 Task 5 (Plan/Insights hooks).
  ['paidOn (demo)', () => compose.paidOn('1 sep', 'en'), 'paid 1 Sep'],
  ['incomeOnPayday (demo)', () => compose.incomeOnPayday('€ 3.300', 24, 'en'), '€ 3.300 on the 24th'],
  ['fixedMonthlyPosts (demo)', () => compose.fixedMonthlyPosts('€ 1.830', 14, 'en'), '€ 1.830 per month, 14 items'],
  ['setAsideMonthly (demo)', () => compose.setAsideMonthly('€ 165', 'en'), '€ 165 per month set aside'],
  ['bufferPct (demo)', () => compose.bufferPct(32, 'en'), 'Buffer 32 %'],
  ['parkedAmount (demo)', () => compose.parkedAmount('€ 329', 'en'), '€ 329 parked'],
  ['contractEndingShort (demo)', () => compose.contractEndingShort('Energie', '1 mrt', 'en'), 'Energy ends 1 Mar'],
  ['monthlyOnDay (demo)', () => compose.monthlyOnDay(24, 'en'), 'monthly, 24th'],
  ['commitmentMonthlyOnDay (demo)', () => compose.commitmentMonthlyOnDay('Woningstichting', 24, 'en'), 'Housing association · monthly, 24th'],
  ['perPeriodRange (demo)', () => compose.perPeriodRange('€ 1.120', '24 aug', '23 sep', 'en'), '€ 1.120 per period · 24 Aug – 23 Sep'],
  ['perMonthOnTrack (demo)', () => compose.perMonthOnTrack('€ 250', 'en'), '€ 250 per month · on track'],
  ['outstandingAtProvider (demo)', () => compose.outstandingAtProvider('€ 412', 1, '5 okt', 'en'), '€ 412 at 1 provider · next instalment 5 Oct'],
  ['contractsSummary (demo)', () => compose.contractsSummary(5, 1, 'en'), '5 contracts · 1 ends soon'],
  ['incomeMonthlyOnDay (demo)', () => compose.incomeMonthlyOnDay('€ 3.300', 24, 'en'), '€ 3.300 per month · payday the 24th'],
  ['yearlyInMonth confirmed (demo)', () => compose.yearlyInMonth('mei', true, 'en'), 'yearly, May'],
  ['yearlyInMonth unconfirmed (demo)', () => compose.yearlyInMonth('december', false, 'en'), 'yearly, December · not confirmed'],
  ['endsOn (demo)', () => compose.endsOn('1 mrt', 'en'), 'ends 1 Mar'],
  ['perMonthNote (demo)', () => compose.perMonthNote('€ 145', 'opzegtermijn 30 dagen', 'en'), '€ 145 per month · 30 days notice'],
  // Stage D2 Task 8 (PlanWhatIf toggles).
  ['perMonth (demo, gym)', () => compose.perMonth('€ 29', 'en'), '€ 29 per month'],
  ['perMonth (demo, netflix)', () => compose.perMonth('€ 12', 'en'), '€ 12 per month'],
  // Stage D2 Task 10 (Insights overview/category/leaks/health).
  ['cycleRange (demo)', () => compose.cycleRange('24 aug', '23 sep', 'en'), '24 Aug – 23 Sep'],
  ['thisPeriodDays (demo)', () => compose.thisPeriodDays(21, 31, 'en'), 'this period, day 21 of 31'],
  ['pctOfVariable (demo)', () => compose.pctOfVariable(33, 'en'), '33 % of variable'],
  // Stage D2 Task 6 (Plan hub / To confirm / To confirm — senders).
  ['incomeCount (demo)', () => compose.incomeCount(2, 'en'), '2 income'],
  ['senderAdded bol.com (demo)', () => compose.senderAdded(6, 'en'), 'Sender added, 6 orders read'],
  ['senderAdded Thuisbezorgd (demo)', () => compose.senderAdded(3, 'en'), 'Sender added, 3 orders read'],
  ['senderAdded any count', () => compose.senderAdded(12, 'en'), 'Sender added, 12 orders read'],
  ['loginAt', () => compose.loginAt('Lidl Plus', 'en'), "Sign in at Lidl Plus; you'll return here automatically."],
  ['senderAdded one', () => compose.senderAdded(1, 'en'), 'Sender added, 1 order read'],
  // Mail triage (T6): a task with no title from the mail is named after its sender.
  ['taskTitle without a title', () => compose.taskTitle('', 'Kapper', 'en'), 'Mail from Kapper'],
  ['taskTitle without a title (nl)', () => compose.taskTitle('  ', 'Kapper', 'nl'), 'Mail van Kapper'],
  ['taskTitle without a title (ar)', () => compose.taskTitle('', 'Kapper', 'ar'), 'بريد من Kapper'],
  // Review fix: a sender's name is a proper name and is never translated word by word ("Gemeente" is a dictionary word).
  ['taskTitle keeps the sender name (en)', () => compose.taskTitle('', 'Gemeente', 'en'), 'Mail from Gemeente'],
  ['taskTitle keeps the sender name (ar)', () => compose.taskTitle('', 'Gemeente', 'ar'), 'بريد من Gemeente'],
  ['taskTitle keeps the mail\'s own title', () => compose.taskTitle('Tandarts controle', 'Tandarts-zuid', 'en'), 'Tandarts controle'],
  // Task 11 (Insights: groceries tree, subcategory, product, movers, compare).
  ['rangeVsPrevious (demo)', () => compose.rangeVsPrevious('24 aug', '23 sep', 'en'), '24 Aug – 23 Sep against the previous period'],
  ['ofLimitOnTrack (demo)', () => compose.ofLimitOnTrack('€ 480', 'fine', 'en'), 'of € 480 · on track'],
  ['withoutReceiptNote (demo)', () => compose.withoutReceiptNote('€ 69', 'en'), '€ 69 without receipt · scan or link receipts to see everything'],
  ['coverage 83 (demo)', () => compose.coverage(83, 'en'), 'coverage 83 %'],
  ['coverage 70 (alt)', () => compose.coverage(70, 'en'), 'coverage 70 %'],
  ['coverage 90 (alt)', () => compose.coverage(90, 'en'), 'coverage 90 %'],
  ['shareOfParentVisits (demo)', () => compose.shareOfParentVisits(13, 'boodschappen', 9, 'en'), '13 % of groceries · 9 visits'],
  ['vsPreviousPeriod (demo)', () => compose.vsPreviousPeriod('+ € 6,10', 'en'), '+ € 6,10 vs last period'],
  ['median6Periods (demo)', () => compose.median6Periods('€ 37', 'en'), 'median 6 periods € 37'],
  ['boughtTimes 6 (demo)', () => compose.boughtTimes(6, 'en'), '6× bought'],
  ['boughtTimes 1', () => compose.boughtTimes(1, 'en'), '1× bought'],
  // Triage #13: only the amount is isolated; the space before it stays outside the isolate.
  ['nibudReference (demo)', () => compose.nibudReference('€ 420', 'en'), 'Nibud € 420'],
  // Final-review M3: the non-demo Plan composers translate through their own rules (demo figures and others).
  ['ofTargetPct (demo)', () => compose.ofTargetPct('€ 3.000', 32, 'en'), 'of € 3.000 · 32 %'],
  ['ofTargetPct (alt)', () => compose.ofTargetPct('€ 5.000', 7, 'en'), 'of € 5.000 · 7 %'],
  ['afterBufferNote (demo)', () => compose.afterBufferNote('€ 1.400', 'en'), '€ 1.400 · after buffer'],
  ['afterBufferNote (alt)', () => compose.afterBufferNote('€ 2.500', 'en'), '€ 2.500 · after buffer'],
  ['provisionAnnual (demo)', () => compose.provisionAnnual('juli', '€ 1.200', 'en'), 'July · € 1.200 per year'],
  ['provisionAnnual (alt)', () => compose.provisionAnnual('maart', '€ 250', 'en'), 'March · € 250 per year'],
  ['perMonthSetAside (demo)', () => compose.perMonthSetAside('€ 100', 'en'), '€ 100 /mo'],
  ['perMonthSetAside (alt)', () => compose.perMonthSetAside('€ 55', 'en'), '€ 55 /mo'],
  ['fixedSummary (demo)', () => compose.fixedSummary('€ 1.830', '€ 680', '€ 1.150', 'en'), '€ 1.830 per month · paid € 680 this period, € 1.150 to go'],
  ['fixedSummary (alt)', () => compose.fixedSummary('€ 900', '€ 400', '€ 500', 'en'), '€ 900 per month · paid € 400 this period, € 500 to go'],
  ['perPeriod (demo)', () => compose.perPeriod('€ 1.120', 'en'), '€ 1.120 per period'],
  ['perPeriod (alt)', () => compose.perPeriod('€ 1.020', 'en'), '€ 1.020 per period'],
])('en: %s', (_name, run, want) => {
  expect(run()).toBe(want);
});

// Arabic number agreement (decision recorded in docs/DECISIONS.md, 2026-09-18): a counted
// noun takes the plural for 3-10 and the singular-accusative everywhere else, so every
// counted family is asserted on both sides of that boundary.
test.each([
  ['itemCount 7 (plural)', () => compose.itemCount(7, 'ar'), '7 أصناف'],
  ['itemCount 14 (accusative)', () => compose.itemCount(14, 'ar'), '14 صنفًا'],
  ['daysLeft 3 (plural)', () => compose.daysLeft(3, 'ar'), '3 أيام أخرى'],
  ['daysLeft 11 (accusative)', () => compose.daysLeft(11, 'ar'), '11 يومًا آخر'],
  ['daysAgo 4 (plural)', () => compose.daysAgo(4, 'ar'), 'قبل 4 أيام'],
  ['daysAgo 12 (accusative)', () => compose.daysAgo(12, 'ar'), 'قبل 12 يومًا'],
  ['receiptsToCheck 5 (plural)', () => compose.receiptsToCheck(5, 'ar'), '5 إيصالات للمراجعة'],
  ['receiptsToCheck 12 (accusative)', () => compose.receiptsToCheck(12, 'ar'), '12 إيصالًا للمراجعة'],
  ['aliases 4 (plural)', () => compose.aliases(4, 'ar'), '4 أسماء بديلة'],
  ['aliases 15 (accusative)', () => compose.aliases(15, 'ar'), '15 اسمًا بديلًا'],
  ['senders 5 (plural)', () => compose.senders(5, 'ar'), '5 مرسلين'],
  ['senders 15 (accusative)', () => compose.senders(15, 'ar'), '15 مرسلًا'],
  ['fixedCostsToConfirm 5 (plural)', () => compose.fixedCostsToConfirm(5, 'ar'), '5 تكاليف ثابتة للتأكيد'],
  ['fixedCostsToConfirm 12 (accusative)', () => compose.fixedCostsToConfirm(12, 'ar'), '12 تكلفةً ثابتةً للتأكيد'],
  ['uncategorised 6 (plural)', () => compose.uncategorised(6, 'ar'), '6 معاملات بلا فئة'],
  ['daysToPaydayCovered 6 (plural)', () => compose.daysToPaydayCovered(6, 'ar'), '6 أيام حتى الراتب. التكاليف الثابتة مغطّاة.'],
  ['daysToPaydayCovered 12 (accusative)', () => compose.daysToPaydayCovered(12, 'ar'), '12 يومًا حتى الراتب. التكاليف الثابتة مغطّاة.'],
  ['perDayUntilPayday 9 (plural)', () => compose.perDayUntilPayday('€ 18', 9, 'ar'), '⁦€ 18⁩ في اليوم، 9 أيام حتى الراتب'],
  ['perDayUntilPayday 11 (accusative)', () => compose.perDayUntilPayday('€ 18', 11, 'ar'), '⁦€ 18⁩ في اليوم، 11 يومًا حتى الراتب'],
  ['tabBadge Te controleren', () => compose.tabBadge('Te controleren', 7, 'ar'), 'للمراجعة · 7'],
  ['tabBadge Actief', () => compose.tabBadge('Actief', 3, 'ar'), 'نشط · 3'],
  ['tabBadge Voorgesteld', () => compose.tabBadge('Voorgesteld', 5, 'ar'), 'مقترح · 5'],
  ['tabBadge Geblokkeerd', () => compose.tabBadge('Geblokkeerd', 2, 'ar'), 'محظور · 2'],
  ['tabBadge E-mail', () => compose.tabBadge('E-mail', 4, 'ar'), 'البريد · 4'],
  ['tabBadge Vaste lasten', () => compose.tabBadge('Vaste lasten', 9, 'ar'), 'التكاليف الثابتة · 9'],
  ['updatedAt', () => compose.updatedAt('09:41', 'ar'), 'حُدّث 09:41'],
  ['expectedOn', () => compose.expectedOn('24 sep', 'ar'), 'متوقع 24 سبتمبر'],
  ['viewAll', () => compose.viewAll(22, 'ar'), 'عرض الـ 22 كلها'],
  ['stepOf', () => compose.stepOf(2, 4, 'ar'), 'الخطوة 2 من 4'],
  ['dayOfCycle', () => compose.dayOfCycle(4, 30, 'ar'), 'اليوم 4 من 30'],
  ['inboxUnread', () => compose.inboxUnread(5, 'ar'), 'الوارد، 5 غير مقروءة'],
  ['moreItems', () => compose.moreItems(12, 'ar'), '… 12 أخرى'],
  ['notSeenPeriods 3 (plural)', () => compose.notSeenPeriods(3, 'ar'), 'لم تُرَ منذ 3 فترات'],
  ['decideInDays 9 (plural)', () => compose.decideInDays(9, false, 'ar'), 'قرّر بعد 9 أيام'],
  ['decideInDays 14 (accusative)', () => compose.decideInDays(14, false, 'ar'), 'قرّر بعد 14 يومًا'],
  ['confirmAllHighConfidence', () => compose.confirmAllHighConfidence(4, 'ar'), 'تأكيد كل ما هو عالي الثقة (4)'],
  ['sendersFound 5 (plural)', () => compose.sendersFound(5, 'ar'), 'وُجد 5 مرسلين'],
  ['sendersFound 15 (accusative)', () => compose.sendersFound(15, 'ar'), 'وُجد 15 مرسلًا'],
  ['expiresInDays 8 (plural)', () => compose.expiresInDays(8, 'ar'), 'ينتهي بعد 8 أيام'],
  ['expiresInDays 12 (accusative)', () => compose.expiresInDays(12, 'ar'), 'ينتهي بعد 12 يومًا'],
  ['wishesToDecide 9 (plural)', () => compose.wishesToDecide(9, 'ar'), '9 أمنيات للبتّ فيها'],
  ['rulerLabel over', () => compose.rulerLabel('Uit eten', 96, 90, 'over', 'ar'), 'الأكل خارج المنزل، 96 من 90 يورو، تجاوز'],
  ['fixedCostLabel', () => compose.fixedCostLabel('Huur', 'ar'), 'تكلفة ثابتة الإيجار'],
  ['accountsCount with day', () => compose.accountsCount(2, 'gisteren', 'ar'), 'أمس · حسابان'],
  ['paydayOn', () => compose.paydayOn('24 sep', 'ar'), 'الراتب 24 سبتمبر'],
  ['belowZero', () => compose.belowZero(8410, 'ar'), 'أنت ⁦€ 84⁩ تحت الصفر هذه الفترة'],
  ['notUpdatedSince', () => compose.notUpdatedSince(3, 'ar'), 'لم يُحدَّث منذ 3 أيام'],
  ['shortfall', () => compose.shortfall(21000, 'ar'), 'نقص ⁦€ 210⁩'],
  ['fixedCostsCount', () => compose.fixedCostsCount(3, 'ar'), '3 تكاليف ثابتة'],
  ['commitmentDue', () => compose.commitmentDue('Huur', '24 sep', 'ar'), 'الإيجار، 24 سبتمبر'],
  ['daysOfAllowance', () => compose.daysOfAllowance(2.13, 'ar'), 'هذا 2,13 يوم من ميزانيتك اليومية.'],
  ['thenPerDay', () => compose.thenPerDay('€ 30', 'ar'), 'بعدها ⁦€ 30⁩ في اليوم حتى الراتب.'],
  ['thenBelowZero', () => compose.thenBelowZero('€ 88', 'ar'), 'ستكون ⁦€ 88⁩ تحت الصفر هذه الفترة.'],
  ['categoryAfter', () => compose.categoryAfter('Kleding', '€ 176', '€ 150', 'ar'), 'الملابس سيصبح ⁦€ 176⁩ من ⁦€ 150⁩.'],
  ['perDayDays 11 (demo)', () => compose.perDayDays(11, 'ar'), 'في اليوم، 11 يومًا'],
  ['dayOrdinal 24 (demo)', () => compose.dayOrdinal(24, 'ar'), '24'],
  ['receiptItems (demo)', () => compose.receiptItems('Albert Heijn', 14, 'ar'), 'Albert Heijn، 14 صنفًا'],
  ['receiptItems (alt)', () => compose.receiptItems('Jumbo', 8, 'ar'), 'Jumbo، 8 أصناف'],
  ['receiptSource (demo)', () => compose.receiptSource('23 aug', 'foto', 'ar'), '23 أغسطس · صورة'],
  ['receiptSource (demo 2)', () => compose.receiptSource('26 aug', 'Lidl Plus', 'ar'), '26 أغسطس · Lidl Plus'],
  ['receiptsNear (demo)', () => compose.receiptsNear(3, '24 aug', 'ar'), 'إيصالات بلا معاملة، ± 3 أيام حول 24 أغسطس'],
  ['partOfFixedCost (demo)', () => compose.partOfFixedCost('Huur', 'ar'), 'جزء من التكلفة الثابتة: الإيجار'],
  ['applyToEarlier (demo)', () => compose.applyToEarlier(14, 'Albert Heijn', 'ar'), 'طبّق أيضًا على 14 معاملة سابقة من Albert Heijn'],
  ['categorySaved (demo)', () => compose.categorySaved('Boodschappen', 14, 'ar'), 'حُفظت الفئة البقالة، وطُبّقت أيضًا على 14 معاملة سابقة'],
  ['categorySaved (alt)', () => compose.categorySaved('Kleding', 2, 'ar'), 'حُفظت الفئة الملابس، وطُبّقت أيضًا على 2 معاملة سابقة'],
  ['itemsDisappear (demo)', () => compose.itemsDisappear(14, 'ar'), 'تختفي الأصناف الـ 14 من رؤاك. تبقى المعاملة.'],
  ['linkedTo (demo)', () => compose.linkedTo('Lidl', 3418, 'gisteren', 'ar'), 'مرتبط بـ: Lidl ⁦€ 34,18⁩ أمس'],
  ['itemSumOk', () => compose.itemSumOk(3418, 'ar'), 'مجموع الأصناف ⁦€ 34,18⁩ ✓'],
  ['itemSumMismatch', () => compose.itemSumMismatch(3368, 3418, 'ar'), 'المجموع ⁦€ 33,68⁩ ≠ الإجمالي ⁦€ 34,18⁩'],
  ['tapItemToCorrect', () => compose.tapItemToCorrect('ar'), '· اضغط على صنف لتصحيحه'],
  ['receiptSavedLinked (demo)', () => compose.receiptSavedLinked('Lidl', 3418, 'ar'), 'حُفظ الإيصال، مرتبط بـ Lidl ⁦€ 34,18⁩'],
  ['alsoAppliedToEarlier 1', () => compose.alsoAppliedToEarlier(1, 'ar'), 'يُطبَّق أيضًا على عنصر سابق واحد بالاسم نفسه.'],
  ['opensInBrowser (alt)', () => compose.opensInBrowser('ING', 'ar'), 'يفتح ING في المتصفح'],
  ['consentValidUntil (alt)', () => compose.consentValidUntil('2027-01-05', 'ar'), 'الإذن ساري حتى 5 يناير 2027'],
  ['alsoAppliedToEarlier (alt)', () => compose.alsoAppliedToEarlier(5, 'ar'), 'يُطبَّق أيضًا على 5 عناصر سابقة بالاسم نفسه.'],
  ['alsoAppliedToEarlier (11+)', () => compose.alsoAppliedToEarlier(12, 'ar'), 'يُطبَّق أيضًا على 12 عنصرًا سابقًا بالاسم نفسه.'],
  ['weekRange (demo)', () => compose.weekRange('7', '13 sep', 'ar'), '7 – 13 سبتمبر'],
  ['ofAmount', () => compose.ofAmount('€ 218', '€ 253', 'ar'), '⁦€ 218⁩ من ⁦€ 253⁩'],
  ['klarnaPlan (demo)', () => compose.klarnaPlan(3, 3433, '5 okt', 'ar'), '3 × ⁦€ 34,33⁩ · التالي 5 أكتوبر'],
  ['klarnaPlan (alt)', () => compose.klarnaPlan(4, 1250, '12 nov', 'ar'), '4 × ⁦€ 12,50⁩ · التالي 12 نوفمبر'],
  ['toBank (demo)', () => compose.toBank('ING', 'ar'), 'إلى ING'],
  ['consentBody (demo)', () => compose.consentBody('ING', 'ar'), 'تسجّل الدخول لدى ING في المتصفح. كومباس يرى فقط الحسابات التي تختارها هناك، 180 يومًا.'],
  ['disconnectBank (demo)', () => compose.disconnectBank('ABN AMRO', 'ar'), 'قطع الاتصال بـ ABN AMRO؟'],
  ['bankLinked (demo)', () => compose.bankLinked('ING', 1, 'ar'), 'رُبط ING، حساب واحد'],
  ['accountLine (demo)', () => compose.accountLine('NL•• •••• 1234', '14:02', 181240, undefined, 'ar'), 'NL•• •••• 1234 · حُدّث 14:02 · € 1.812,40'],
  ['accountLine with goal (demo)', () => compose.accountLine('NL•• •••• 5678', '14:02', 96000, 'Buffer', 'ar'), 'NL•• •••• 5678 · حُدّث 14:02 · € 960,00 · الهدف Buffer'],
  ['expectedCategory (demo)', () => compose.expectedCategory('Boodschappen', 'Koffie & snacks', 'ar'), 'البقالة → المتوقع القهوة والوجبات الخفيفة'],
  ['expectedCategory (alt)', () => compose.expectedCategory('Overig', 'Vervoer', 'ar'), 'أخرى → المتوقع المواصلات'],
  ['restoreBody (demo)', () => compose.restoreBody('gisteren 14:00', 'ar'), 'هذا يستبدل كل البيانات على هذا الهاتف بنسخة الأمس 14:00.'],
  ['restoreBodyFile (renamed backup)', () => compose.restoreBodyFile('mijn-kompas.enc', 'ar'), 'هذا يستبدل كل البيانات على هذا الهاتف بملف النسخة الاحتياطية mijn-kompas.enc.'],
  ['paceWord tight (CategoryTile chip)', () => compose.paceWord('tight', 'ar'), 'متقدّم'],
  ['nibudProfileLine', () => compose.nibudProfileLine('single', '2000-2750', 'ar'), 'Nibud: فرد، ⁦€ 2.000⁩–2.750'],
  ['apiKeyFor (demo)', () => compose.apiKeyFor('DeepSeek', 'ar'), 'مفتاح API (DeepSeek)'],
  ['wishTitle (demo)', () => compose.wishTitle('Sneakers', 8000, 'ar'), 'حذاء رياضي · ⁦€ 80⁩'],
  ['parkedOn (demo)', () => compose.parkedOn('6 sep', 'ar'), 'أُوقف في 6 سبتمبر'],
  ['moreDaysUntil (demo)', () => compose.moreDaysUntil(7, '20 sep', 'ar'), '7 أيام أخرى، حتى 20 سبتمبر'],
  ['addSender (demo)', () => compose.addSender('bol.com', 'ar'), 'إضافة المرسل؟ bol.com'],
  ['savingsAccount (demo)', () => compose.savingsAccount('NL•• 5678', 'ar'), 'حساب التوفير NL•• 5678'],
  ['amountOn next (demo)', () => compose.amountOn('€ 103,00', '5 okt', 'ar'), '⁦€ 103,00⁩ · 5 أكتوبر'],
  ['amountOn last (demo)', () => compose.amountOn('€ 103,00', '5 sep', 'ar'), '⁦€ 103,00⁩ · 5 سبتمبر'],
  // Stage D2 Task 5 (Plan/Insights hooks).
  ['paidOn (demo)', () => compose.paidOn('1 sep', 'ar'), 'مدفوع 1 سبتمبر'],
  ['incomeOnPayday (demo)', () => compose.incomeOnPayday('€ 3.300', 24, 'ar'), '⁦€ 3.300⁩ في يوم 24'],
  ['fixedMonthlyPosts (demo)', () => compose.fixedMonthlyPosts('€ 1.830', 14, 'ar'), '⁦€ 1.830⁩ شهريًا، 14 بندًا'],
  ['setAsideMonthly (demo)', () => compose.setAsideMonthly('€ 165', 'ar'), '⁦€ 165⁩ شهريًا جانبًا'],
  ['bufferPct (demo)', () => compose.bufferPct(32, 'ar'), 'الاحتياطي 32 %'],
  ['parkedAmount (demo)', () => compose.parkedAmount('€ 329', 'ar'), '⁦€ 329⁩ مؤجَّلة'],
  ['contractEndingShort (demo)', () => compose.contractEndingShort('Energie', '1 mrt', 'ar'), 'الطاقة تنتهي 1 مارس'],
  ['monthlyOnDay (demo)', () => compose.monthlyOnDay(24, 'ar'), 'شهريًا، يوم 24'],
  ['commitmentMonthlyOnDay (demo)', () => compose.commitmentMonthlyOnDay('Woningstichting', 24, 'ar'), 'جمعية الإسكان · شهريًا، يوم 24'],
  ['perPeriodRange (demo)', () => compose.perPeriodRange('€ 1.120', '24 aug', '23 sep', 'ar'), '⁦€ 1.120⁩ في الفترة · 24 أغسطس – 23 سبتمبر'],
  ['perMonthOnTrack (demo)', () => compose.perMonthOnTrack('€ 250', 'ar'), '⁦€ 250⁩ شهريًا · على المسار'],
  ['outstandingAtProvider (demo)', () => compose.outstandingAtProvider('€ 412', 1, '5 okt', 'ar'), '⁦€ 412⁩ لدى مزوّد واحد · القسط التالي 5 أكتوبر'],
  ['contractsSummary (demo)', () => compose.contractsSummary(5, 1, 'ar'), '5 عقود · واحد ينتهي قريبًا'],
  ['incomeMonthlyOnDay (demo)', () => compose.incomeMonthlyOnDay('€ 3.300', 24, 'ar'), '⁦€ 3.300⁩ شهريًا · يوم الراتب 24'],
  ['yearlyInMonth confirmed (demo)', () => compose.yearlyInMonth('mei', true, 'ar'), 'سنويًا، مايو'],
  ['yearlyInMonth unconfirmed (demo)', () => compose.yearlyInMonth('december', false, 'ar'), 'سنويًا، ديسمبر · غير مؤكد'],
  ['endsOn (demo)', () => compose.endsOn('1 mrt', 'ar'), 'ينتهي 1 مارس'],
  ['perMonthNote (demo)', () => compose.perMonthNote('€ 145', 'opzegtermijn 30 dagen', 'ar'), '⁦€ 145⁩ شهريًا · مهلة إلغاء 30 يومًا'],
  // Stage D2 Task 8 (PlanWhatIf toggles).
  ['perMonth (demo, gym)', () => compose.perMonth('€ 29', 'ar'), '⁦€ 29⁩ شهريًا'],
  ['perMonth (demo, netflix)', () => compose.perMonth('€ 12', 'ar'), '⁦€ 12⁩ شهريًا'],
  // Stage D2 Task 10 (Insights overview/category/leaks/health).
  ['cycleRange (demo)', () => compose.cycleRange('24 aug', '23 sep', 'ar'), '24 أغسطس – 23 سبتمبر'],
  ['thisPeriodDays (demo)', () => compose.thisPeriodDays(21, 31, 'ar'), 'هذه الفترة، اليوم 21 من 31'],
  ['pctOfVariable (demo)', () => compose.pctOfVariable(33, 'ar'), '33 % من المتغير'],
  // Stage D2 Task 6 (Plan hub / To confirm / To confirm — senders).
  ['incomeCount (demo)', () => compose.incomeCount(2, 'ar'), '2 دخل'],
  ['senderAdded bol.com (demo)', () => compose.senderAdded(6, 'ar'), 'أُضيف المرسل، قُرئت 6 طلبات'],
  ['senderAdded Thuisbezorgd (demo)', () => compose.senderAdded(3, 'ar'), 'أُضيف المرسل، قُرئت 3 طلبات'],
  ['senderAdded any count', () => compose.senderAdded(12, 'ar'), 'أُضيف المرسل، الطلبات المقروءة: 12'],
  ['loginAt', () => compose.loginAt('Lidl Plus', 'ar'), 'سجّل الدخول لدى Lidl Plus؛ ستعود تلقائيًا بعدها.'],
  ['senderAdded one', () => compose.senderAdded(1, 'ar'), 'أُضيف المرسل، قُرئ طلب واحد'],
  // Task 11 (Insights: groceries tree, subcategory, product, movers, compare).
  ['rangeVsPrevious (demo)', () => compose.rangeVsPrevious('24 aug', '23 sep', 'ar'), '24 أغسطس – 23 سبتمبر مقابل الفترة السابقة'],
  ['ofLimitOnTrack (demo)', () => compose.ofLimitOnTrack('€ 480', 'fine', 'ar'), 'من ⁦€ 480⁩ · على المسار'],
  ['withoutReceiptNote (demo)', () => compose.withoutReceiptNote('€ 69', 'ar'), '⁦€ 69⁩ بلا إيصال · امسح أو اربط إيصالات لرؤية كل شيء'],
  ['coverage 83 (demo)', () => compose.coverage(83, 'ar'), 'تغطية 83 %'],
  ['coverage 70 (alt)', () => compose.coverage(70, 'ar'), 'تغطية 70 %'],
  ['coverage 90 (alt)', () => compose.coverage(90, 'ar'), 'تغطية 90 %'],
  ['shareOfParentVisits (demo)', () => compose.shareOfParentVisits(13, 'boodschappen', 9, 'ar'), '13 % من البقالة · 9 زيارات'],
  ['vsPreviousPeriod (demo)', () => compose.vsPreviousPeriod('+ € 6,10', 'ar'), '⁦+ € 6,10⁩ مقارنة بالفترة السابقة'],
  ['median6Periods (demo)', () => compose.median6Periods('€ 37', 'ar'), 'وسيط 6 فترات ⁦€ 37⁩'],
  ['boughtTimes 6 (demo)', () => compose.boughtTimes(6, 'ar'), '6× مشتراة'],
  ['boughtTimes 1', () => compose.boughtTimes(1, 'ar'), '1× مشتراة'],
  // Triage #13: only the amount is isolated; the space before it stays outside the isolate.
  ['nibudReference (demo)', () => compose.nibudReference('€ 420', 'ar'), 'Nibud ⁦€ 420⁩'],
  // Final-review M3: the non-demo Plan composers translate through their own rules (demo figures and others).
  ['ofTargetPct (demo)', () => compose.ofTargetPct('€ 3.000', 32, 'ar'), 'من ⁦€ 3.000⁩ · 32 %'],
  ['ofTargetPct (alt)', () => compose.ofTargetPct('€ 5.000', 7, 'ar'), 'من ⁦€ 5.000⁩ · 7 %'],
  ['afterBufferNote (demo)', () => compose.afterBufferNote('€ 1.400', 'ar'), '⁦€ 1.400⁩ · بعد الاحتياطي'],
  ['afterBufferNote (alt)', () => compose.afterBufferNote('€ 2.500', 'ar'), '⁦€ 2.500⁩ · بعد الاحتياطي'],
  ['provisionAnnual (demo)', () => compose.provisionAnnual('juli', '€ 1.200', 'ar'), 'يوليو · ⁦€ 1.200⁩ في السنة'],
  ['provisionAnnual (alt)', () => compose.provisionAnnual('maart', '€ 250', 'ar'), 'مارس · ⁦€ 250⁩ في السنة'],
  ['perMonthSetAside (demo)', () => compose.perMonthSetAside('€ 100', 'ar'), '⁦€ 100⁩ /شهر'],
  ['perMonthSetAside (alt)', () => compose.perMonthSetAside('€ 55', 'ar'), '⁦€ 55⁩ /شهر'],
  ['fixedSummary (demo)', () => compose.fixedSummary('€ 1.830', '€ 680', '€ 1.150', 'ar'), '⁦€ 1.830⁩ شهريًا · دُفع ⁦€ 680⁩ هذه الفترة، المتبقي ⁦€ 1.150⁩'],
  ['fixedSummary (alt)', () => compose.fixedSummary('€ 900', '€ 400', '€ 500', 'ar'), '⁦€ 900⁩ شهريًا · دُفع ⁦€ 400⁩ هذه الفترة، المتبقي ⁦€ 500⁩'],
  ['perPeriod (demo)', () => compose.perPeriod('€ 1.120', 'ar'), '⁦€ 1.120⁩ في الفترة'],
  ['perPeriod (alt)', () => compose.perPeriod('€ 1.020', 'ar'), '⁦€ 1.020⁩ في الفترة'],
])('ar: %s', (_name, run, want) => {
  expect(run()).toBe(want);
});

// Phase 8: a full stop or comma after an amount belongs to the sentence, not the LTR isolate — inside it, RTL
// shows the stop beside the number instead of at the sentence's end.
test('an amount\'s isolate ends at its last digit', () => {
  expect(isolateAmounts('بمقدار € 14. يبقى', 'ar')).toBe('بمقدار ⁦€ 14⁩. يبقى');
  expect(isolateAmounts('من € 1.234,56، ثم', 'ar')).toBe('من ⁦€ 1.234,56⁩، ثم');
  expect(isolateAmounts('− € 20,', 'ar')).toBe('⁦− € 20⁩,');
});

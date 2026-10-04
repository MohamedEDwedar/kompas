import { t, tr, trStored, trName, dirOf, ruleCount, isolateAmounts } from '../index';
import * as compose from '../compose';
import patterns from '@i18n/patterns.json';
import en from '@i18n/en.json';
import ar from '@i18n/ar.json';
import { arText } from '@/test-utils/arabic';

const { toConfirm } = compose;

test('t returns the language text by id', () => {
  expect(t('today', 'en')).toBe('Today');
  expect(t('today', 'nl')).toBe('Vandaag');
  expect(t('today', 'ar')).not.toBe('Vandaag');
});
test('t falls back to English, then to the id', () => {
  expect(t('no-such-id', 'en')).toBe('no-such-id');
});
test('tr translates a composed English sentence through patterns', () => {
  expect(tr('3 to confirm', 'nl')).toBe('3 te bevestigen');
  expect(tr('3 to confirm', 'en')).toBe('3 to confirm');
  expect(tr('seen 3×, last 11 Sep', 'nl')).toBe('gezien 3×, laatste 11 sep');
  expect(tr('seen 3×, last 11 Sep', 'ar')).toBe('شوهد ٣×، آخر مرة ١١ سبتمبر');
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
  expect(tr('Safe to spend', 'nl')).toBe('Vrij te besteden');
  expect(tr('Safe to spend', 'en')).toBe('Safe to spend');
});
// A stored value (a category or goal name, a label the owner typed) may be Dutch — stored before English first — or
// English; trStored translates both.
test('trStored translates a stored Dutch or English value', () => {
  expect(trStored('Boodschappen', 'en')).toBe('Groceries');
  expect(trStored('Boodschappen', 'ar')).toBe(t('groceries', 'ar'));
  expect(trStored('Groceries', 'nl')).toBe('Boodschappen');
  expect(trStored('Boodschappen', 'nl')).toBe('Boodschappen');
  expect(trStored('Energie · Vattenfall', 'en')).toBe('Energy · Vattenfall');
  expect(trStored('Mijn eigen potje', 'en')).toBe('Mijn eigen potje');
});
// A name from the data is a proper name: only its Dutch reading translates, an English word in it never does.
test('trName translates a name only through its Dutch reading', () => {
  expect(trName('Huur · Woningstichting', 'en')).toBe('Rent · Housing association');
  expect(trName('Action', 'nl')).toBe('Action');
  expect(trName('Action', 'ar')).toBe('Action');
  expect(trName('Albert Heijn', 'ar')).toBe('Albert Heijn');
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
  expect(tr(tr('of € 480', 'ar'), 'ar')).toBe(tr('of € 480', 'ar'));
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
  expect(tr('11 Sep', 'nl')).toBe('11 sep');
  expect(tr('11 Sep', 'ar')).toBe('١١ سبتمبر');
  expect(tr("Sep '26", 'ar')).toBe("سبتمبر '٢٦");
  expect(tr("Mar '26", 'nl')).toBe("mrt '26");
  expect(tr('Sep', 'ar')).toBe('سبت'); // bare abbreviation (chart axis) stays short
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
test('rules whose nl/ar is the "(function)" sentinel are excluded from the compiled rule set', () => {
  const expected = (patterns as { nl: unknown; ar: unknown }[]).filter(
    (p) => p.nl !== '(function)' && p.ar !== '(function)'
  ).length;
  expect(ruleCount()).toBe(expected);
});
test('tr matches rules against the English text, not pre-tokenised text', () => {
  expect(tr('Sum 5 ≠ total 10', 'nl')).toBe('Som 5 ≠ totaal 10');
  expect(tr('Sum 5 ≠ total 10', 'ar')).not.toMatch(/Sum|total/);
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
  ['perDayUntilPayday', () => compose.perDayUntilPayday('€ 18', 9, 'en'), '€18 per day, 9 days to payday'],
  ['updatedAt', () => compose.updatedAt('09:41', 'en'), 'updated 09:41'],
  ['tabBadge Te controleren', () => compose.tabBadge('To check', 7, 'en'), 'To check · 7'],
  ['tabBadge Actief', () => compose.tabBadge('Active', 3, 'en'), 'Active · 3'],
  ['tabBadge Voorgesteld', () => compose.tabBadge('Proposed', 5, 'en'), 'Proposed · 5'],
  ['tabBadge Geblokkeerd', () => compose.tabBadge('Blocked', 2, 'en'), 'Blocked · 2'],
  ['tabBadge E-mail', () => compose.tabBadge('E-mail', 4, 'en'), 'E-mail · 4'],
  ['tabBadge Vaste lasten', () => compose.tabBadge('Fixed costs', 9, 'en'), 'Fixed costs · 9'],
  ['confirmAllHighConfidence', () => compose.confirmAllHighConfidence(4, 'en'), 'Confirm all with high confidence (4)'],
  ['inboxUnread', () => compose.inboxUnread(5, 'en'), 'Inbox, 5 unread'],
  ['moreItems', () => compose.moreItems(12, 'en'), '… 12 more'],
  ['toConfirm', () => compose.toConfirm(4, 'en'), '4 to confirm'],
  ['seenTimes', () => compose.seenTimes(5, '11 Sep', 'en'), 'seen 5×, last 11 Sep'],
  ['rulerLabel over', () => compose.rulerLabel('Uit eten', 96, 90, 'over', 'en'), 'Eating out, 96 of 90 euro, over'],
  ['rulerLabel fine', () => compose.rulerLabel('Boodschappen', 312, 400, 'fine', 'en'), 'Groceries, 312 of 400 euro, on track'],
  ['fixedCostLabel', () => compose.fixedCostLabel('Huur', 'en'), 'fixed cost Rent'],
  ['expectedOn', () => compose.expectedOn('24 Sep', 'en'), 'expected 24 Sep'],
  ['accountsCount with day', () => compose.accountsCount(2, 'yesterday', 'en'), 'yesterday · 2 accounts'],
  ['paydayOn', () => compose.paydayOn('24 Sep', 'en'), 'payday 24 Sep'],
  ['belowZero', () => compose.belowZero(8410, 'en'), 'You are €84 below zero this period'],
  ['notUpdatedSince', () => compose.notUpdatedSince(3, 'en'), 'not updated for 3 days'],
  ['shortfall', () => compose.shortfall(21000, 'en'), '€210 short'],
  ['fixedCostsCount', () => compose.fixedCostsCount(3, 'en'), '3 fixed costs'],
  ['commitmentDue', () => compose.commitmentDue('Huur', '24 Sep', 'en'), 'Rent, 24 Sep'],
  ['daysOfAllowance', () => compose.daysOfAllowance(2.13, 'en'), 'That\'s 2.13 days of your daily budget.'],
  ['daysOfAllowance whole', () => compose.daysOfAllowance(3, 'en'), "That's 3 days of your daily budget."],
  ['thenPerDay', () => compose.thenPerDay('€ 30', 'en'), 'Then €30 per day until payday.'],
  ['thenBelowZero', () => compose.thenBelowZero('€ 88', 'en'), 'You\'d then be €88 below zero this period.'],
  ['categoryAfter', () => compose.categoryAfter('Kleding', '€ 176', '€ 150', 'en'), 'Clothing would then be at €176 of €150.'],
  ['perDayDays 11 (demo)', () => compose.perDayDays(11, 'en'), 'Per day, 11 days'],
  ['dayOrdinal 24 (demo)', () => compose.dayOrdinal(24, 'en'), '24th'],
  ['receiptItems (demo)', () => compose.receiptItems('Albert Heijn', 14, 'en'), 'Albert Heijn, 14 items'],
  ['receiptItems (alt)', () => compose.receiptItems('Jumbo', 8, 'en'), 'Jumbo, 8 items'],
  ['receiptSource (demo)', () => compose.receiptSource('23 Aug', 'photo', 'en'), '23 Aug · photo'],
  ['receiptSource (demo 2)', () => compose.receiptSource('26 Aug', 'Lidl Plus', 'en'), '26 Aug · Lidl Plus'],
  ['receiptsNear (demo)', () => compose.receiptsNear(3, '24 Aug', 'en'), 'Receipts without a transaction, ± 3 days around 24 Aug'],
  ['partOfFixedCost (demo)', () => compose.partOfFixedCost('Huur', 'en'), 'Part of fixed cost: Rent'],
  ['applyToEarlier (demo)', () => compose.applyToEarlier(14, 'Albert Heijn', 'en'), 'Also apply to 14 earlier Albert Heijn transactions'],
  ['categorySaved (demo)', () => compose.categorySaved('Boodschappen', 14, 'en'), 'Category Groceries saved, also applied to 14 earlier transactions'],
  ['categorySaved (alt)', () => compose.categorySaved('Kleding', 2, 'en'), 'Category Clothing saved, also applied to 2 earlier transactions'],
  ['itemsDisappear (demo)', () => compose.itemsDisappear(14, 'en'), 'The 14 items disappear from your insights. The transaction stays.'],
  ['linkedTo (demo)', () => compose.linkedTo('Lidl', 3418, 'yesterday', 'en'), 'Linked to: Lidl €34.18 yesterday'],
  ['itemSumOk', () => compose.itemSumOk(3418, 'en'), 'Item sum €34.18 ✓'],
  ['itemSumMismatch', () => compose.itemSumMismatch(3368, 3418, 'en'), 'Sum €33.68 ≠ total €34.18'],
  ['tapItemToCorrect', () => compose.tapItemToCorrect('en'), '· tap an item to correct'],
  ['receiptSavedLinked (demo)', () => compose.receiptSavedLinked('Lidl', 3418, 'en'), 'Receipt saved, linked to Lidl €34.18'],
  ['receiptSavedLinked (alt)', () => compose.receiptSavedLinked('Albert Heijn', 6742, 'en'), 'Receipt saved, linked to Albert Heijn €67.42'],
  ['alsoAppliedToEarlier 1', () => compose.alsoAppliedToEarlier(1, 'en'), 'Also applied to 1 earlier item with the same name.'],
  ['opensInBrowser (demo)', () => compose.opensInBrowser('ABN AMRO', 'en'), 'Opens ABN AMRO in the browser'],
  ['opensInBrowser (alt)', () => compose.opensInBrowser('ING', 'en'), 'Opens ING in the browser'],
  ['consentValidUntil (demo)', () => compose.consentValidUntil('2027-03-12', 'en'), 'Consent valid until 12 Mar 2027'],
  ['consentValidUntil (alt)', () => compose.consentValidUntil('2027-01-05T00:00:00+00:00', 'en'), 'Consent valid until 5 Jan 2027'],
  ['alsoAppliedToEarlier (demo)', () => compose.alsoAppliedToEarlier(3, 'en'), 'Also applied to 3 earlier items with the same name.'],
  ['alsoAppliedToEarlier (alt)', () => compose.alsoAppliedToEarlier(12, 'en'), 'Also applied to 12 earlier items with the same name.'],
  ['weekRange (demo)', () => compose.weekRange('7', '13 Sep', 'en'), '7 – 13 Sep'],
  ['ofAmount', () => compose.ofAmount('€ 218', '€ 253', 'en'), '€218 of €253'],
  ['klarnaPlan (demo)', () => compose.klarnaPlan(3, 3433, '5 Oct', 'en'), '3 × €34.33 · next 5 Oct'],
  ['klarnaPlan (alt)', () => compose.klarnaPlan(4, 1250, '12 Nov', 'en'), '4 × €12.50 · next 12 Nov'],
  ['payLaterDue en', () => compose.payLaterDue('5 Oct', 'en'), 'Pay later · due 5 Oct'],
  ['payLaterDue nl', () => compose.payLaterDue('5 Oct', 'nl'), 'Later betalen · te betalen 5 okt'],
  ['klarnaPlan nl', () => compose.klarnaPlan(4, 1250, '12 Nov', 'nl'), '4 × € 12,50 · volgende 12 nov'],
  ['toBank (demo)', () => compose.toBank('ING', 'en'), 'To ING'],
  ['toBank (alt)', () => compose.toBank('Rabobank', 'en'), 'To Rabobank'],
  ['consentBody (demo)', () => compose.consentBody('ING', 'en'), 'You sign in at ING in the browser. Kompas only sees the accounts you choose there, 180 days.'],
  ['disconnectBank (demo)', () => compose.disconnectBank('ABN AMRO', 'en'), 'Disconnect ABN AMRO?'],
  ['bankLinked (demo)', () => compose.bankLinked('ING', 1, 'en'), 'ING connected, 1 account'],
  ['accountLine (demo)', () => compose.accountLine('NL•• •••• 1234', '14:02', 181240, undefined, 'en'), 'NL•• •••• 1234 · updated 14:02 · €1,812.40'],
  ['accountLine with goal (demo)', () => compose.accountLine('NL•• •••• 5678', '14:02', 96000, 'Buffer', 'en'), 'NL•• •••• 5678 · updated 14:02 · €960.00 · target Buffer'],
  ['expectedCategory (demo)', () => compose.expectedCategory('Boodschappen', 'Koffie & snacks', 'en'), 'Groceries → expected Coffee & snacks'],
  ['expectedCategory (alt)', () => compose.expectedCategory('Overig', 'Vervoer', 'en'), 'Other → expected Transport'],
  ['restoreBody (demo)', () => compose.restoreBody('yesterday 14:00', 'en'), 'This replaces all data on this phone with the backup from yesterday 14:00.'],
  ['restoreBodyFile (renamed backup)', () => compose.restoreBodyFile('mijn-kompas.enc', 'en'), 'This replaces all data on this phone with the backup file mijn-kompas.enc.'],
  ['paceWord tight (CategoryTile chip)', () => compose.paceWord('tight', 'en'), 'ahead of pace'],
  ['nibudProfileLine', () => compose.nibudProfileLine('single', '2000-2750', 'en'), 'Nibud: single, €2,000–2,750'],
  ['apiKeyFor (demo)', () => compose.apiKeyFor('DeepSeek', 'en'), 'API key (DeepSeek)'],
  ['wishTitle (demo)', () => compose.wishTitle('Sneakers', 8000, 'en'), 'Sneakers · €80'],
  ['parkedOn (demo)', () => compose.parkedOn('6 Sep', 'en'), 'Parked on 6 Sep'],
  ['moreDaysUntil (demo)', () => compose.moreDaysUntil(7, '20 Sep', 'en'), '7 more days, until 20 Sep'],
  ['addSender (demo)', () => compose.addSender('bol.com', 'en'), 'Add sender? bol.com'],
  ['savingsAccount (demo)', () => compose.savingsAccount('NL•• 5678', 'en'), 'Savings account NL•• 5678'],
  ['amountOn next (demo)', () => compose.amountOn('€ 103,00', '5 Oct', 'en'), '€103.00 · 5 Oct'],
  ['amountOn last (demo)', () => compose.amountOn('€ 103,00', '5 Sep', 'en'), '€103.00 · 5 Sep'],
  // Stage D2 Task 5 (Plan/Insights hooks).
  ['paidOn (demo)', () => compose.paidOn('1 Sep', 'en'), 'paid 1 Sep'],
  ['incomeOnPayday (demo)', () => compose.incomeOnPayday('€ 3.300', 24, 'en'), '€3,300 on the 24th'],
  ['fixedMonthlyPosts (demo)', () => compose.fixedMonthlyPosts('€ 1.830', 14, 'en'), '€1,830 per month, 14 items'],
  ['setAsideMonthly (demo)', () => compose.setAsideMonthly('€ 165', 'en'), '€165 per month set aside'],
  ['bufferPct (demo)', () => compose.bufferPct(32, 'en'), 'Buffer 32 %'],
  ['parkedAmount (demo)', () => compose.parkedAmount('€ 329', 'en'), '€329 parked'],
  ['contractEndingShort (demo)', () => compose.contractEndingShort('energy', '1 Mar', 'en'), 'Energy ends 1 Mar'],
  ['monthlyOnDay (demo)', () => compose.monthlyOnDay(24, 'en'), 'monthly, 24th'],
  ['commitmentMonthlyOnDay (demo)', () => compose.commitmentMonthlyOnDay('Housing association', 24, 'en'), 'Housing association · monthly, 24th'],
  ['perPeriodRange (demo)', () => compose.perPeriodRange('€ 1.120', '24 Aug', '23 Sep', 'en'), '€1,120 per period · 24 Aug – 23 Sep'],
  ['perMonthOnTrack (demo)', () => compose.perMonthOnTrack('€ 250', 'en'), '€250 per month · on track'],
  ['outstandingAtProvider (demo)', () => compose.outstandingAtProvider('€ 412', 1, '5 Oct', 'en'), '€412 at 1 provider · next instalment 5 Oct'],
  ['contractsSummary (demo)', () => compose.contractsSummary(5, 1, 'en'), '5 contracts · 1 ends soon'],
  ['incomeMonthlyOnDay (demo)', () => compose.incomeMonthlyOnDay('€ 3.300', 24, 'en'), '€3,300 per month · payday the 24th'],
  ['yearlyInMonth confirmed (demo)', () => compose.yearlyInMonth('May', true, 'en'), 'yearly, May'],
  ['yearlyInMonth unconfirmed (demo)', () => compose.yearlyInMonth('December', false, 'en'), 'yearly, December · not confirmed'],
  ['endsOn (demo)', () => compose.endsOn('1 Mar', 'en'), 'ends 1 Mar'],
  ['perMonthNote (demo)', () => compose.perMonthNote('€ 145', '30 days notice', 'en'), '€145 per month · 30 days notice'],
  // Stage D2 Task 8 (PlanWhatIf toggles).
  ['perMonth (demo, gym)', () => compose.perMonth('€ 29', 'en'), '€29 per month'],
  ['perMonth (demo, netflix)', () => compose.perMonth('€ 12', 'en'), '€12 per month'],
  // Stage D2 Task 10 (Insights overview/category/leaks/health).
  ['cycleRange (demo)', () => compose.cycleRange('24 Aug', '23 Sep', 'en'), '24 Aug – 23 Sep'],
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
  ['rangeVsPrevious (demo)', () => compose.rangeVsPrevious('24 Aug', '23 Sep', 'en'), '24 Aug – 23 Sep against the previous period'],
  ['ofLimitOnTrack (demo)', () => compose.ofLimitOnTrack('€ 480', 'fine', 'en'), 'of €480 · on track'],
  ['withoutReceiptNote (demo)', () => compose.withoutReceiptNote('€ 69', 'en'), '€69 without receipt · scan or link receipts to see everything'],
  ['coverage 83 (demo)', () => compose.coverage(83, 'en'), 'coverage 83 %'],
  ['coverage 70 (alt)', () => compose.coverage(70, 'en'), 'coverage 70 %'],
  ['coverage 90 (alt)', () => compose.coverage(90, 'en'), 'coverage 90 %'],
  ['shareOfParentVisits (demo)', () => compose.shareOfParentVisits(13, 'groceries', 9, 'en'), '13 % of groceries · 9 visits'],
  ['vsPreviousPeriod (demo)', () => compose.vsPreviousPeriod('+ € 6,10', 'en'), '+€6.10 vs last period'],
  ['median6Periods (demo)', () => compose.median6Periods('€ 37', 'en'), 'median 6 periods €37'],
  ['boughtTimes 6 (demo)', () => compose.boughtTimes(6, 'en'), '6× bought'],
  ['boughtTimes 1', () => compose.boughtTimes(1, 'en'), '1× bought'],
  // Triage #13: only the amount is isolated; the space before it stays outside the isolate.
  ['nibudReference (demo)', () => compose.nibudReference('€ 420', 'en'), 'Nibud €420'],
  // Final-review M3: the non-demo Plan composers translate through their own rules (demo figures and others).
  ['ofTargetPct (demo)', () => compose.ofTargetPct('€ 3.000', 32, 'en'), 'of €3,000 · 32 %'],
  ['ofTargetPct (alt)', () => compose.ofTargetPct('€ 5.000', 7, 'en'), 'of €5,000 · 7 %'],
  ['afterBufferNote (demo)', () => compose.afterBufferNote('€ 1.400', 'en'), '€1,400 · after buffer'],
  ['afterBufferNote (alt)', () => compose.afterBufferNote('€ 2.500', 'en'), '€2,500 · after buffer'],
  ['provisionAnnual (demo)', () => compose.provisionAnnual('July', '€ 1.200', 'en'), 'July · €1,200 per year'],
  ['provisionAnnual (alt)', () => compose.provisionAnnual('March', '€ 250', 'en'), 'March · €250 per year'],
  ['perMonthSetAside (demo)', () => compose.perMonthSetAside('€ 100', 'en'), '€100 /mo'],
  ['perMonthSetAside (alt)', () => compose.perMonthSetAside('€ 55', 'en'), '€55 /mo'],
  ['fixedSummary (demo)', () => compose.fixedSummary('€ 1.830', '€ 680', '€ 1.150', 'en'), '€1,830 per month · paid €680 this period, €1,150 to go'],
  ['fixedSummary (alt)', () => compose.fixedSummary('€ 900', '€ 400', '€ 500', 'en'), '€900 per month · paid €400 this period, €500 to go'],
  ['perPeriod (demo)', () => compose.perPeriod('€ 1.120', 'en'), '€1,120 per period'],
  ['perPeriod (alt)', () => compose.perPeriod('€ 1.020', 'en'), '€1,020 per period'],
])('en: %s', (_name, run, want) => {
  expect(run()).toBe(want);
});

// Arabic number agreement (decision recorded in docs/DECISIONS.md, 2026-09-18): a counted
// noun takes the plural for 3-10 and the singular-accusative everywhere else, so every
// counted family is asserted on both sides of that boundary.
test.each([
  ['itemCount 7 (plural)', () => compose.itemCount(7, 'ar'), '٧ أصناف'],
  ['itemCount 14 (accusative)', () => compose.itemCount(14, 'ar'), '١٤ صنفًا'],
  ['daysLeft 3 (plural)', () => compose.daysLeft(3, 'ar'), '٣ أيام أخرى'],
  ['daysLeft 11 (accusative)', () => compose.daysLeft(11, 'ar'), '١١ يومًا آخر'],
  ['daysAgo 4 (plural)', () => compose.daysAgo(4, 'ar'), 'قبل ٤ أيام'],
  ['daysAgo 12 (accusative)', () => compose.daysAgo(12, 'ar'), 'قبل ١٢ يومًا'],
  ['receiptsToCheck 5 (plural)', () => compose.receiptsToCheck(5, 'ar'), '٥ إيصالات للمراجعة'],
  ['receiptsToCheck 12 (accusative)', () => compose.receiptsToCheck(12, 'ar'), '١٢ إيصالًا للمراجعة'],
  ['aliases 4 (plural)', () => compose.aliases(4, 'ar'), '٤ أسماء بديلة'],
  ['aliases 15 (accusative)', () => compose.aliases(15, 'ar'), '١٥ اسمًا بديلًا'],
  ['senders 5 (plural)', () => compose.senders(5, 'ar'), '٥ مرسلين'],
  ['senders 15 (accusative)', () => compose.senders(15, 'ar'), '١٥ مرسلًا'],
  ['fixedCostsToConfirm 5 (plural)', () => compose.fixedCostsToConfirm(5, 'ar'), '٥ تكاليف ثابتة للتأكيد'],
  ['fixedCostsToConfirm 12 (accusative)', () => compose.fixedCostsToConfirm(12, 'ar'), '١٢ تكلفةً ثابتةً للتأكيد'],
  ['uncategorised 6 (plural)', () => compose.uncategorised(6, 'ar'), '٦ معاملات بلا فئة'],
  ['daysToPaydayCovered 6 (plural)', () => compose.daysToPaydayCovered(6, 'ar'), '٦ أيام حتى الراتب. التكاليف الثابتة مغطّاة.'],
  ['daysToPaydayCovered 12 (accusative)', () => compose.daysToPaydayCovered(12, 'ar'), '١٢ يومًا حتى الراتب. التكاليف الثابتة مغطّاة.'],
  ['perDayUntilPayday 9 (plural)', () => compose.perDayUntilPayday('€ 18', 9, 'ar'), arText('⁦١٨ يورو⁩ في اليوم، ٩ أيام حتى الراتب')],
  ['perDayUntilPayday 11 (accusative)', () => compose.perDayUntilPayday('€ 18', 11, 'ar'), arText('⁦١٨ يورو⁩ في اليوم، ١١ يومًا حتى الراتب')],
  ['tabBadge Te controleren', () => compose.tabBadge('To check', 7, 'ar'), 'للمراجعة · ٧'],
  ['tabBadge Actief', () => compose.tabBadge('Active', 3, 'ar'), 'نشط · ٣'],
  ['tabBadge Voorgesteld', () => compose.tabBadge('Proposed', 5, 'ar'), 'مقترح · ٥'],
  ['tabBadge Geblokkeerd', () => compose.tabBadge('Blocked', 2, 'ar'), 'محظور · ٢'],
  ['tabBadge E-mail', () => compose.tabBadge('E-mail', 4, 'ar'), 'البريد · ٤'],
  ['tabBadge Vaste lasten', () => compose.tabBadge('Fixed costs', 9, 'ar'), 'التكاليف الثابتة · ٩'],
  ['updatedAt', () => compose.updatedAt('09:41', 'ar'), 'حُدّث ٠٩:٤١'],
  ['expectedOn', () => compose.expectedOn('24 Sep', 'ar'), 'متوقع ٢٤ سبتمبر'],
  ['viewAll', () => compose.viewAll(22, 'ar'), 'عرض الـ ٢٢ كلها'],
  ['stepOf', () => compose.stepOf(2, 4, 'ar'), 'الخطوة ٢ من ٤'],
  ['dayOfCycle', () => compose.dayOfCycle(4, 30, 'ar'), 'اليوم ٤ من ٣٠'],
  ['inboxUnread', () => compose.inboxUnread(5, 'ar'), 'الوارد، ٥ غير مقروءة'],
  ['moreItems', () => compose.moreItems(12, 'ar'), '… ١٢ أخرى'],
  ['notSeenPeriods 3 (plural)', () => compose.notSeenPeriods(3, 'ar'), 'لم تُرَ منذ ٣ فترات'],
  ['decideInDays 9 (plural)', () => compose.decideInDays(9, false, 'ar'), 'قرّر بعد ٩ أيام'],
  ['decideInDays 14 (accusative)', () => compose.decideInDays(14, false, 'ar'), 'قرّر بعد ١٤ يومًا'],
  ['confirmAllHighConfidence', () => compose.confirmAllHighConfidence(4, 'ar'), 'تأكيد كل ما هو عالي الثقة (٤)'],
  ['sendersFound 5 (plural)', () => compose.sendersFound(5, 'ar'), 'وُجد ٥ مرسلين'],
  ['sendersFound 15 (accusative)', () => compose.sendersFound(15, 'ar'), 'وُجد ١٥ مرسلًا'],
  ['expiresInDays 8 (plural)', () => compose.expiresInDays(8, 'ar'), 'ينتهي بعد ٨ أيام'],
  ['expiresInDays 12 (accusative)', () => compose.expiresInDays(12, 'ar'), 'ينتهي بعد ١٢ يومًا'],
  ['wishesToDecide 9 (plural)', () => compose.wishesToDecide(9, 'ar'), '٩ أمنيات للبتّ فيها'],
  ['rulerLabel over', () => compose.rulerLabel('Uit eten', 96, 90, 'over', 'ar'), 'الأكل خارج المنزل، ٩٦ من ⁦٩٠ يورو⁩، تجاوز'],
  ['fixedCostLabel', () => compose.fixedCostLabel('Huur', 'ar'), 'تكلفة ثابتة الإيجار'],
  ['accountsCount with day', () => compose.accountsCount(2, 'yesterday', 'ar'), 'أمس · حسابان'],
  ['paydayOn', () => compose.paydayOn('24 Sep', 'ar'), 'الراتب ٢٤ سبتمبر'],
  ['belowZero', () => compose.belowZero(8410, 'ar'), arText('أنت ⁦٨٤ يورو⁩ تحت الصفر هذه الفترة')],
  ['notUpdatedSince', () => compose.notUpdatedSince(3, 'ar'), 'لم يُحدَّث منذ ٣ أيام'],
  ['shortfall', () => compose.shortfall(21000, 'ar'), arText('نقص ⁦٢١٠ يورو⁩')],
  ['fixedCostsCount', () => compose.fixedCostsCount(3, 'ar'), '٣ تكاليف ثابتة'],
  ['commitmentDue', () => compose.commitmentDue('Huur', '24 Sep', 'ar'), 'الإيجار، ٢٤ سبتمبر'],
  ['daysOfAllowance', () => compose.daysOfAllowance(2.13, 'ar'), 'هذا ٢٫١٣ يوم من ميزانيتك اليومية.'],
  ['thenPerDay', () => compose.thenPerDay('€ 30', 'ar'), arText('بعدها ⁦٣٠ يورو⁩ في اليوم حتى الراتب.')],
  ['thenBelowZero', () => compose.thenBelowZero('€ 88', 'ar'), arText('ستكون ⁦٨٨ يورو⁩ تحت الصفر هذه الفترة.')],
  ['categoryAfter', () => compose.categoryAfter('Kleding', '€ 176', '€ 150', 'ar'), arText('الملابس سيصبح ⁦١٧٦ يورو⁩ من ⁦١٥٠ يورو⁩.')],
  ['perDayDays 11 (demo)', () => compose.perDayDays(11, 'ar'), 'في اليوم، ١١ يومًا'],
  ['dayOrdinal 24 (demo)', () => compose.dayOrdinal(24, 'ar'), '٢٤'],
  ['receiptItems (demo)', () => compose.receiptItems('Albert Heijn', 14, 'ar'), 'Albert Heijn، ١٤ صنفًا'],
  ['receiptItems (alt)', () => compose.receiptItems('Jumbo', 8, 'ar'), 'Jumbo، ٨ أصناف'],
  ['receiptSource (demo)', () => compose.receiptSource('23 Aug', 'photo', 'ar'), '٢٣ أغسطس · صورة'],
  ['receiptSource (demo 2)', () => compose.receiptSource('26 Aug', 'Lidl Plus', 'ar'), '٢٦ أغسطس · Lidl Plus'],
  ['receiptsNear (demo)', () => compose.receiptsNear(3, '24 Aug', 'ar'), 'إيصالات بلا معاملة، ± ٣ أيام حول ٢٤ أغسطس'],
  ['partOfFixedCost (demo)', () => compose.partOfFixedCost('Huur', 'ar'), 'جزء من التكلفة الثابتة: الإيجار'],
  ['applyToEarlier (demo)', () => compose.applyToEarlier(14, 'Albert Heijn', 'ar'), 'طبّق أيضًا على ١٤ معاملة سابقة من Albert Heijn'],
  ['categorySaved (demo)', () => compose.categorySaved('Boodschappen', 14, 'ar'), 'حُفظت الفئة البقالة، وطُبّقت أيضًا على ١٤ معاملة سابقة'],
  ['categorySaved (alt)', () => compose.categorySaved('Kleding', 2, 'ar'), 'حُفظت الفئة الملابس، وطُبّقت أيضًا على ٢ معاملة سابقة'],
  ['itemsDisappear (demo)', () => compose.itemsDisappear(14, 'ar'), 'تختفي الأصناف الـ ١٤ من رؤاك. تبقى المعاملة.'],
  ['linkedTo (demo)', () => compose.linkedTo('Lidl', 3418, 'yesterday', 'ar'), arText('مرتبط بـ: Lidl ⁦٣٤٫١٨ يورو⁩ أمس')],
  ['itemSumOk', () => compose.itemSumOk(3418, 'ar'), arText('مجموع الأصناف ⁦٣٤٫١٨ يورو⁩ ✓')],
  ['itemSumMismatch', () => compose.itemSumMismatch(3368, 3418, 'ar'), arText('المجموع ⁦٣٣٫٦٨ يورو⁩ ≠ الإجمالي ⁦٣٤٫١٨ يورو⁩')],
  ['tapItemToCorrect', () => compose.tapItemToCorrect('ar'), '· اضغط على صنف لتصحيحه'],
  ['receiptSavedLinked (demo)', () => compose.receiptSavedLinked('Lidl', 3418, 'ar'), arText('حُفظ الإيصال، مرتبط بـ Lidl ⁦٣٤٫١٨ يورو⁩')],
  ['alsoAppliedToEarlier 1', () => compose.alsoAppliedToEarlier(1, 'ar'), 'يُطبَّق أيضًا على عنصر سابق واحد بالاسم نفسه.'],
  ['opensInBrowser (alt)', () => compose.opensInBrowser('ING', 'ar'), 'يفتح ING في المتصفح'],
  ['consentValidUntil (alt)', () => compose.consentValidUntil('2027-01-05', 'ar'), 'الإذن ساري حتى ٥ يناير ٢٠٢٧'],
  ['alsoAppliedToEarlier (alt)', () => compose.alsoAppliedToEarlier(5, 'ar'), 'يُطبَّق أيضًا على ٥ عناصر سابقة بالاسم نفسه.'],
  ['alsoAppliedToEarlier (11+)', () => compose.alsoAppliedToEarlier(12, 'ar'), 'يُطبَّق أيضًا على ١٢ عنصرًا سابقًا بالاسم نفسه.'],
  ['weekRange (demo)', () => compose.weekRange('7', '13 Sep', 'ar'), '٧ – ١٣ سبتمبر'],
  ['ofAmount', () => compose.ofAmount('€ 218', '€ 253', 'ar'), arText('⁦٢١٨ يورو⁩ من ⁦٢٥٣ يورو⁩')],
  ['payLaterDue ar', () => compose.payLaterDue('5 Oct', 'ar'), arText('الدفع لاحقًا · مستحق ٥ أكتوبر')],
  ['klarnaPlan (demo)', () => compose.klarnaPlan(3, 3433, '5 Oct', 'ar'), arText('٣ × ⁦٣٤٫٣٣ يورو⁩ · التالي ٥ أكتوبر')],
  ['klarnaPlan (alt)', () => compose.klarnaPlan(4, 1250, '12 Nov', 'ar'), arText('٤ × ⁦١٢٫٥٠ يورو⁩ · التالي ١٢ نوفمبر')],
  ['toBank (demo)', () => compose.toBank('ING', 'ar'), 'إلى ING'],
  ['consentBody (demo)', () => compose.consentBody('ING', 'ar'), 'تسجّل الدخول لدى ING في المتصفح. كومباس يرى فقط الحسابات التي تختارها هناك، ١٨٠ يومًا.'],
  ['disconnectBank (demo)', () => compose.disconnectBank('ABN AMRO', 'ar'), 'قطع الاتصال بـ ABN AMRO؟'],
  ['bankLinked (demo)', () => compose.bankLinked('ING', 1, 'ar'), 'رُبط ING، حساب واحد'],
  ['accountLine (demo)', () => compose.accountLine('NL•• •••• 1234', '14:02', 181240, undefined, 'ar'), arText('NL•• •••• 1234 · حُدّث ١٤:٠٢ · ⁦١٬٨١٢٫٤٠ يورو⁩')],
  ['accountLine with goal (demo)', () => compose.accountLine('NL•• •••• 5678', '14:02', 96000, 'Buffer', 'ar'), arText('NL•• •••• 5678 · حُدّث ١٤:٠٢ · ⁦٩٦٠٫٠٠ يورو⁩ · الهدف Buffer')],
  ['expectedCategory (demo)', () => compose.expectedCategory('Boodschappen', 'Koffie & snacks', 'ar'), 'البقالة → المتوقع القهوة والوجبات الخفيفة'],
  ['expectedCategory (alt)', () => compose.expectedCategory('Overig', 'Vervoer', 'ar'), 'أخرى → المتوقع المواصلات'],
  ['restoreBody (demo)', () => compose.restoreBody('yesterday 14:00', 'ar'), 'هذا يستبدل كل البيانات على هذا الهاتف بنسخة الأمس ١٤:٠٠.'],
  ['restoreBodyFile (renamed backup)', () => compose.restoreBodyFile('mijn-kompas.enc', 'ar'), 'هذا يستبدل كل البيانات على هذا الهاتف بملف النسخة الاحتياطية mijn-kompas.enc.'],
  ['paceWord tight (CategoryTile chip)', () => compose.paceWord('tight', 'ar'), 'متقدّم'],
  ['nibudProfileLine', () => compose.nibudProfileLine('single', '2000-2750', 'ar'), arText('Nibud: فرد، ⁦٢٬٠٠٠–٢٬٧٥٠ يورو⁩')],
  ['apiKeyFor (demo)', () => compose.apiKeyFor('DeepSeek', 'ar'), 'مفتاح API (DeepSeek)'],
  ['wishTitle (demo)', () => compose.wishTitle('Sneakers', 8000, 'ar'), arText('حذاء رياضي · ⁦٨٠ يورو⁩')],
  ['parkedOn (demo)', () => compose.parkedOn('6 Sep', 'ar'), 'أُوقف في ٦ سبتمبر'],
  ['moreDaysUntil (demo)', () => compose.moreDaysUntil(7, '20 Sep', 'ar'), '٧ أيام أخرى، حتى ٢٠ سبتمبر'],
  ['addSender (demo)', () => compose.addSender('bol.com', 'ar'), 'إضافة المرسل؟ bol.com'],
  ['savingsAccount (demo)', () => compose.savingsAccount('NL•• 5678', 'ar'), 'حساب التوفير NL•• 5678'],
  ['amountOn next (demo)', () => compose.amountOn('€ 103,00', '5 Oct', 'ar'), arText('⁦١٠٣٫٠٠ يورو⁩ · ٥ أكتوبر')],
  ['amountOn last (demo)', () => compose.amountOn('€ 103,00', '5 Sep', 'ar'), arText('⁦١٠٣٫٠٠ يورو⁩ · ٥ سبتمبر')],
  // Stage D2 Task 5 (Plan/Insights hooks).
  ['paidOn (demo)', () => compose.paidOn('1 Sep', 'ar'), 'مدفوع ١ سبتمبر'],
  ['incomeOnPayday (demo)', () => compose.incomeOnPayday('€ 3.300', 24, 'ar'), arText('⁦٣٬٣٠٠ يورو⁩ في يوم ٢٤')],
  ['fixedMonthlyPosts (demo)', () => compose.fixedMonthlyPosts('€ 1.830', 14, 'ar'), arText('⁦١٬٨٣٠ يورو⁩ شهريًا، ١٤ بندًا')],
  ['setAsideMonthly (demo)', () => compose.setAsideMonthly('€ 165', 'ar'), arText('⁦١٦٥ يورو⁩ شهريًا جانبًا')],
  ['bufferPct (demo)', () => compose.bufferPct(32, 'ar'), 'الاحتياطي ٣٢ %'],
  ['parkedAmount (demo)', () => compose.parkedAmount('€ 329', 'ar'), arText('⁦٣٢٩ يورو⁩ مؤجَّلة')],
  ['contractEndingShort (demo)', () => compose.contractEndingShort('energy', '1 Mar', 'ar'), 'الطاقة تنتهي ١ مارس'],
  ['monthlyOnDay (demo)', () => compose.monthlyOnDay(24, 'ar'), 'شهريًا، يوم ٢٤'],
  ['commitmentMonthlyOnDay (demo)', () => compose.commitmentMonthlyOnDay('Housing association', 24, 'ar'), 'جمعية الإسكان · شهريًا، يوم ٢٤'],
  ['perPeriodRange (demo)', () => compose.perPeriodRange('€ 1.120', '24 Aug', '23 Sep', 'ar'), arText('⁦١٬١٢٠ يورو⁩ في الفترة · ٢٤ أغسطس – ٢٣ سبتمبر')],
  ['perMonthOnTrack (demo)', () => compose.perMonthOnTrack('€ 250', 'ar'), arText('⁦٢٥٠ يورو⁩ شهريًا · على المسار')],
  ['outstandingAtProvider (demo)', () => compose.outstandingAtProvider('€ 412', 1, '5 Oct', 'ar'), arText('⁦٤١٢ يورو⁩ لدى مزوّد واحد · القسط التالي ٥ أكتوبر')],
  ['contractsSummary (demo)', () => compose.contractsSummary(5, 1, 'ar'), '٥ عقود · واحد ينتهي قريبًا'],
  ['incomeMonthlyOnDay (demo)', () => compose.incomeMonthlyOnDay('€ 3.300', 24, 'ar'), arText('⁦٣٬٣٠٠ يورو⁩ شهريًا · يوم الراتب ٢٤')],
  ['yearlyInMonth confirmed (demo)', () => compose.yearlyInMonth('May', true, 'ar'), 'سنويًا، مايو'],
  ['yearlyInMonth unconfirmed (demo)', () => compose.yearlyInMonth('December', false, 'ar'), 'سنويًا، ديسمبر · غير مؤكد'],
  ['endsOn (demo)', () => compose.endsOn('1 Mar', 'ar'), 'ينتهي ١ مارس'],
  ['perMonthNote (demo)', () => compose.perMonthNote('€ 145', '30 days notice', 'ar'), arText('⁦١٤٥ يورو⁩ شهريًا · مهلة إلغاء ٣٠ يومًا')],
  // Stage D2 Task 8 (PlanWhatIf toggles).
  ['perMonth (demo, gym)', () => compose.perMonth('€ 29', 'ar'), arText('⁦٢٩ يورو⁩ شهريًا')],
  ['perMonth (demo, netflix)', () => compose.perMonth('€ 12', 'ar'), arText('⁦١٢ يورو⁩ شهريًا')],
  // Stage D2 Task 10 (Insights overview/category/leaks/health).
  ['cycleRange (demo)', () => compose.cycleRange('24 Aug', '23 Sep', 'ar'), '٢٤ أغسطس – ٢٣ سبتمبر'],
  ['thisPeriodDays (demo)', () => compose.thisPeriodDays(21, 31, 'ar'), 'هذه الفترة، اليوم ٢١ من ٣١'],
  ['pctOfVariable (demo)', () => compose.pctOfVariable(33, 'ar'), '٣٣ % من المتغير'],
  // Stage D2 Task 6 (Plan hub / To confirm / To confirm — senders).
  ['incomeCount (demo)', () => compose.incomeCount(2, 'ar'), '٢ دخل'],
  ['senderAdded bol.com (demo)', () => compose.senderAdded(6, 'ar'), 'أُضيف المرسل، قُرئت ٦ طلبات'],
  ['senderAdded Thuisbezorgd (demo)', () => compose.senderAdded(3, 'ar'), 'أُضيف المرسل، قُرئت ٣ طلبات'],
  ['senderAdded any count', () => compose.senderAdded(12, 'ar'), 'أُضيف المرسل، الطلبات المقروءة: ١٢'],
  ['loginAt', () => compose.loginAt('Lidl Plus', 'ar'), 'سجّل الدخول في ⁨Lidl Plus⁩؛ ستعود إلى هنا تلقائيًا.'],
  ['senderAdded one', () => compose.senderAdded(1, 'ar'), 'أُضيف المرسل، قُرئ طلب واحد'],
  // Task 11 (Insights: groceries tree, subcategory, product, movers, compare).
  ['rangeVsPrevious (demo)', () => compose.rangeVsPrevious('24 Aug', '23 Sep', 'ar'), '٢٤ أغسطس – ٢٣ سبتمبر مقابل الفترة السابقة'],
  ['ofLimitOnTrack (demo)', () => compose.ofLimitOnTrack('€ 480', 'fine', 'ar'), arText('من ⁦٤٨٠ يورو⁩ · على المسار')],
  ['withoutReceiptNote (demo)', () => compose.withoutReceiptNote('€ 69', 'ar'), arText('⁦٦٩ يورو⁩ بلا إيصال · امسح أو اربط إيصالات لرؤية كل شيء')],
  ['coverage 83 (demo)', () => compose.coverage(83, 'ar'), 'تغطية ٨٣ %'],
  ['coverage 70 (alt)', () => compose.coverage(70, 'ar'), 'تغطية ٧٠ %'],
  ['coverage 90 (alt)', () => compose.coverage(90, 'ar'), 'تغطية ٩٠ %'],
  ['shareOfParentVisits (demo)', () => compose.shareOfParentVisits(13, 'groceries', 9, 'ar'), '١٣ % من البقالة · ٩ زيارات'],
  ['vsPreviousPeriod (demo)', () => compose.vsPreviousPeriod('+ € 6,10', 'ar'), arText('⁦+٦٫١٠ يورو⁩ مقارنة بالفترة السابقة')],
  ['median6Periods (demo)', () => compose.median6Periods('€ 37', 'ar'), arText('وسيط ٦ فترات ⁦٣٧ يورو⁩')],
  ['boughtTimes 6 (demo)', () => compose.boughtTimes(6, 'ar'), '٦× مشتراة'],
  ['boughtTimes 1', () => compose.boughtTimes(1, 'ar'), '١× مشتراة'],
  // Triage #13: only the amount is isolated; the space before it stays outside the isolate.
  ['nibudReference (demo)', () => compose.nibudReference('€ 420', 'ar'), arText('Nibud ⁦٤٢٠ يورو⁩')],
  // Final-review M3: the non-demo Plan composers translate through their own rules (demo figures and others).
  ['ofTargetPct (demo)', () => compose.ofTargetPct('€ 3.000', 32, 'ar'), arText('من ⁦٣٬٠٠٠ يورو⁩ · ٣٢ %')],
  ['ofTargetPct (alt)', () => compose.ofTargetPct('€ 5.000', 7, 'ar'), arText('من ⁦٥٬٠٠٠ يورو⁩ · ٧ %')],
  ['afterBufferNote (demo)', () => compose.afterBufferNote('€ 1.400', 'ar'), arText('⁦١٬٤٠٠ يورو⁩ · بعد الاحتياطي')],
  ['afterBufferNote (alt)', () => compose.afterBufferNote('€ 2.500', 'ar'), arText('⁦٢٬٥٠٠ يورو⁩ · بعد الاحتياطي')],
  ['provisionAnnual (demo)', () => compose.provisionAnnual('July', '€ 1.200', 'ar'), arText('يوليو · ⁦١٬٢٠٠ يورو⁩ في السنة')],
  ['provisionAnnual (alt)', () => compose.provisionAnnual('March', '€ 250', 'ar'), arText('مارس · ⁦٢٥٠ يورو⁩ في السنة')],
  ['perMonthSetAside (demo)', () => compose.perMonthSetAside('€ 100', 'ar'), arText('⁦١٠٠ يورو⁩ /شهر')],
  ['perMonthSetAside (alt)', () => compose.perMonthSetAside('€ 55', 'ar'), arText('⁦٥٥ يورو⁩ /شهر')],
  ['fixedSummary (demo)', () => compose.fixedSummary('€ 1.830', '€ 680', '€ 1.150', 'ar'), arText('⁦١٬٨٣٠ يورو⁩ شهريًا · دُفع ⁦٦٨٠ يورو⁩ هذه الفترة، المتبقي ⁦١٬١٥٠ يورو⁩')],
  ['fixedSummary (alt)', () => compose.fixedSummary('€ 900', '€ 400', '€ 500', 'ar'), arText('⁦٩٠٠ يورو⁩ شهريًا · دُفع ⁦٤٠٠ يورو⁩ هذه الفترة، المتبقي ⁦٥٠٠ يورو⁩')],
  ['perPeriod (demo)', () => compose.perPeriod('€ 1.120', 'ar'), arText('⁦١٬١٢٠ يورو⁩ في الفترة')],
  ['perPeriod (alt)', () => compose.perPeriod('€ 1.020', 'ar'), arText('⁦١٬٠٢٠ يورو⁩ في الفترة')],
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

// English first (Task 3): every composer builds English and the rules translate it. Dutch is what the Dutch-source
// composers of the app before the switch built (their literal Dutch), for the demo's own values and for others.
test.each([
  ['seenTimes', () => compose.seenTimes(5, '11 Sep', 'nl'), 'gezien 5×, laatste 11 sep'],
  ['receiptCount 1', () => compose.receiptCount(1, 'nl'), '1 bon'],
  ['receiptCount 5', () => compose.receiptCount(5, 'nl'), '5 bonnen'],
  ['receiptsToCheck 1', () => compose.receiptsToCheck(1, 'nl'), '1 bon te controleren'],
  ['receiptsToCheck 12', () => compose.receiptsToCheck(12, 'nl'), '12 bonnen te controleren'],
  ['wishesToDecide 1', () => compose.wishesToDecide(1, 'nl'), '1 wens te beslissen'],
  ['wishesToDecide 2', () => compose.wishesToDecide(2, 'nl'), '2 wensen te beslissen'],
  ['visits 1', () => compose.visits(1, 'nl'), '1 bezoek'],
  ['visits 6', () => compose.visits(6, 'nl'), '6 bezoeken'],
  ['itemCount', () => compose.itemCount(7, 'nl'), '7 artikelen'],
  ['senders', () => compose.senders(3, 'nl'), '3 afzenders'],
  ['orders', () => compose.orders(8, 'nl'), '8 bestellingen'],
  ['updatedAt', () => compose.updatedAt('09:41', 'nl'), 'bijgewerkt 09:41'],
  ['decideInDays', () => compose.decideInDays(9, false, 'nl'), 'Beslis over 9 dagen'],
  ['decideInDays lower', () => compose.decideInDays(9, true, 'nl'), 'beslis over 9 dagen'],
  ['todayLower', () => compose.todayLower('nl'), 'vandaag'],
  ['paidOf', () => compose.paidOf('€ 680', '€ 1.830', 'nl'), ['€ 680 van € 1.830', 'betaald']],
  ['expectedOn', () => compose.expectedOn('24 Sep', 'nl'), 'verwacht 24 sep'],
  ['paidOn', () => compose.paidOn('1 Sep', 'nl'), 'betaald 1 sep'],
  ['allowanceToday', () => compose.allowanceToday('€ 23', 'nl'), '€ 23 vandaag'],
  ['accountsCount with day (demo)', () => compose.accountsCount(2, 'yesterday', 'nl'), 'gisteren · 2 rekeningen'],
  ['accountsCount with a date', () => compose.accountsCount(3, '12 Sep', 'nl'), '12 sep · 3 rekeningen'],
  ['accountsCount 1', () => compose.accountsCount(1, undefined, 'nl'), '1 rekening'],
  ['accountsCount 4', () => compose.accountsCount(4, undefined, 'nl'), '4 rekeningen'],
  ['paydayOn', () => compose.paydayOn('24 Oct', 'nl'), 'salaris 24 okt'],
  ['belowZero (demo)', () => compose.belowZero(8410, 'nl'), 'Je zit € 84 onder nul deze periode'],
  ['belowZero (alt)', () => compose.belowZero(12000, 'nl'), 'Je zit € 120 onder nul deze periode'],
  ['notUpdatedSince 3', () => compose.notUpdatedSince(3, 'nl'), 'niet bijgewerkt sinds 3 dagen'],
  ['notUpdatedSince 1', () => compose.notUpdatedSince(1, 'nl'), 'niet bijgewerkt sinds 1 dag'],
  ['notUpdatedSince 12', () => compose.notUpdatedSince(12, 'nl'), 'niet bijgewerkt sinds 12 dagen'],
  ['shortfall (demo)', () => compose.shortfall(21000, 'nl'), '€ 210 tekort'],
  ['shortfall (alt)', () => compose.shortfall(5500, 'nl'), '€ 55 tekort'],
  ['commitmentDue (stored Dutch)', () => compose.commitmentDue('Huur', '24 Sep', 'nl'), 'Huur, 24 sep'],
  ['commitmentDue (English)', () => compose.commitmentDue('Rent', '24 Sep', 'nl'), 'Huur, 24 sep'],
  ['labelOnDay', () => compose.labelOnDay('Odido', '15 Sep', 'nl'), 'Odido, 15 sep'],
  ['fixedCostLabel', () => compose.fixedCostLabel('Huur', 'nl'), 'vaste last Huur'],
  ['tabBadge To check', () => compose.tabBadge('To check', 7, 'nl'), 'Te controleren · 7'],
  ['tabBadge Blocked', () => compose.tabBadge('Blocked', 2, 'nl'), 'Geblokkeerd · 2'],
  ['tabBadge Fixed costs', () => compose.tabBadge('Fixed costs', 9, 'nl'), 'Vaste lasten · 9'],
  ['perDayDays (demo)', () => compose.perDayDays(11, 'nl'), 'Per dag, 11 dagen'],
  ['perDayDays (alt)', () => compose.perDayDays(30, 'nl'), 'Per dag, 30 dagen'],
  ['dayOrdinal 24', () => compose.dayOrdinal(24, 'nl'), '24e'],
  ['dayOrdinal 1', () => compose.dayOrdinal(1, 'nl'), '1e'],
  ['dayOrdinal 22', () => compose.dayOrdinal(22, 'nl'), '22e'],
  ['dayOrdinal 13', () => compose.dayOrdinal(13, 'nl'), '13e'],
  ['receiptItems (alt)', () => compose.receiptItems('Jumbo', 8, 'nl'), 'Jumbo, 8 artikelen'],
  ['receiptSource (demo)', () => compose.receiptSource('23 Aug', 'photo', 'nl'), '23 aug · foto'],
  ['receiptSource (alt)', () => compose.receiptSource('2 Sep', 'photo', 'nl'), '2 sep · foto'],
  ['receiptsNear (demo)', () => compose.receiptsNear(3, '24 Aug', 'nl'), 'Bonnen zonder transactie, ± 3 dagen rond 24 aug'],
  ['receiptsNear (alt)', () => compose.receiptsNear(5, '1 Sep', 'nl'), 'Bonnen zonder transactie, ± 5 dagen rond 1 sep'],
  ['partOfFixedCost (stored Dutch)', () => compose.partOfFixedCost('Huur', 'nl'), 'Onderdeel van vaste last: Huur'],
  ['partOfFixedCost (English)', () => compose.partOfFixedCost('Rent', 'nl'), 'Onderdeel van vaste last: Huur'],
  ['partOfFixedCost (a name)', () => compose.partOfFixedCost('Odido', 'nl'), 'Onderdeel van vaste last: Odido'],
  ['applyToEarlier (demo)', () => compose.applyToEarlier(14, 'Albert Heijn', 'nl'), 'Ook toepassen op 14 eerdere transacties van Albert Heijn'],
  ['applyToEarlier (alt)', () => compose.applyToEarlier(3, 'Jumbo', 'nl'), 'Ook toepassen op 3 eerdere transacties van Jumbo'],
  ['itemsDisappear (demo)', () => compose.itemsDisappear(14, 'nl'), 'De 14 artikelen verdwijnen uit je inzichten. De transactie blijft staan.'],
  ['itemsDisappear (alt)', () => compose.itemsDisappear(6, 'nl'), 'De 6 artikelen verdwijnen uit je inzichten. De transactie blijft staan.'],
  ['linkedTo (demo)', () => compose.linkedTo('Lidl', 3418, 'yesterday', 'nl'), 'Gekoppeld aan: Lidl € 34,18 gisteren'],
  ['linkedTo today', () => compose.linkedTo('Jumbo', 1250, 'today', 'nl'), 'Gekoppeld aan: Jumbo € 12,50 vandaag'],
  ['linkedTo a date', () => compose.linkedTo('AH', 999, '3 Sep', 'nl'), 'Gekoppeld aan: AH € 9,99 3 sep'],
  ['consentValidUntil', () => compose.consentValidUntil('2027-01-05', 'nl'), 'Toestemming geldig tot 5 jan 2027'],
  ['restoreBody (demo)', () => compose.restoreBody('yesterday 14:00', 'nl'), 'Dit vervangt alle gegevens op deze telefoon met de back-up van gisteren 14:00.'],
  ['restoreBody (a date)', () => compose.restoreBody('1 Mar 09:15', 'nl'), 'Dit vervangt alle gegevens op deze telefoon met de back-up van 1 mrt 09:15.'],
  ['readingFile', () => compose.readingFile(3, 98, 'nl'), 'Bestand 3 van 98 lezen…'],
  ['importNewCounts', () => compose.importNewCounts(1842, 96, 'nl'), '1.842 nieuw · 96 al geïmporteerd'],
  ['transactionCount 1', () => compose.transactionCount(1, 'nl'), '1 transactie'],
  ['transactionCount', () => compose.transactionCount(508, 'nl'), '508 transacties'],
  ['moneyInOut', () => compose.moneyInOut(1248000, 1123635, 'nl'), 'Ontvangen € 12.480,00 · uitgegeven € 11.236,35'],
  ['categorisedSummary', () => compose.categorisedSummary(23, 8, 'nl'), 'Categorieën toegewezen · 23 te controleren · 8 vaste lasten gevonden'],
  ['evalSummary', () => compose.evalSummary(47, 50, 1800, 0.002, 'nl'), '47 van 50 juist · 1,8 s gemiddeld · € 0,002 per 100'],
  ['parkedOn', () => compose.parkedOn('6 Sep', 'nl'), 'Geparkeerd op 6 sep'],
  ['standingOrderOn 25', () => compose.standingOrderOn(25, 'nl'), 'Periodieke overboeking op de 25e'],
  ['standingOrderOn 1', () => compose.standingOrderOn(1, 'nl'), 'Periodieke overboeking op de 1e'],
  ['standingOrderOn 2', () => compose.standingOrderOn(2, 'nl'), 'Periodieke overboeking op de 2e'],
  ['standingOrderOn 3', () => compose.standingOrderOn(3, 'nl'), 'Periodieke overboeking op de 3e'],
  ['stepsToGo 3', () => compose.stepsToGo(3, 'nl'), 'Nog 3 stappen'],
  ['stepsToGo 1', () => compose.stepsToGo(1, 'nl'), 'Nog 1 stap'],
  ['stepsToGo 12', () => compose.stepsToGo(12, 'nl'), 'Nog 12 stappen'],
  ['addSender', () => compose.addSender('bol.com', 'nl'), 'Afzender toevoegen? bol.com'],
  ['foundOnDay (demo)', () => compose.foundOnDay('€ 3.300', 24, 'nl'), 'Gevonden: € 3.300 op de 24e'],
  ['foundOnDay 1st', () => compose.foundOnDay('€ 2.100', 1, 'nl'), 'Gevonden: € 2.100 op de 1e'],
  ['incomeOnPayday (demo)', () => compose.incomeOnPayday('€ 3.300', 24, 'nl'), '€ 3.300 op de 24e'],
  ['incomeOnPayday 21st', () => compose.incomeOnPayday('€ 2.100', 21, 'nl'), '€ 2.100 op de 21e'],
  ['fixedMonthlyPosts (demo)', () => compose.fixedMonthlyPosts('€ 1.830', 14, 'nl'), '€ 1.830 per maand, 14 posten'],
  ['fixedMonthlyPosts 1', () => compose.fixedMonthlyPosts('€ 60', 1, 'nl'), '€ 60 per maand, 1 post'],
  ['fixedMonthlyPosts 5', () => compose.fixedMonthlyPosts('€ 900', 5, 'nl'), '€ 900 per maand, 5 posten'],
  ['setAsideMonthly', () => compose.setAsideMonthly('€ 40', 'nl'), '€ 40 per maand opzij'],
  ['perMonth', () => compose.perMonth('€ 7,50', 'nl'), '€ 7,50 per maand'],
  ['contractEndingShort (demo)', () => compose.contractEndingShort('energy', '1 Mar', 'nl'), 'Energie loopt af 1 mrt'],
  ['contractEndingShort insurance', () => compose.contractEndingShort('insurance-2', '1 Jun', 'nl'), 'Verzekering loopt af 1 jun'],
  ['contractNotice', () => compose.contractNotice('€ 145', 30, 'nl'), '€ 145 per maand · opzegtermijn 30 dagen'],
  ['contractNotice without amount', () => compose.contractNotice(null, 30, 'nl'), 'opzegtermijn 30 dagen'],
  ['contractSwitch', () => compose.contractSwitch('€ 142', '12 Nov', '31 Dec', 'nl'), '€ 142 per maand · overstappen 12 nov – 31 dec'],
  ['contractEndsNotice', () => compose.contractEndsNotice('€ 27', '15 Jan', 30, 'nl'), '€ 27 per maand · loopt af 15 jan, opzegtermijn 30 dagen'],
  ['contractEndsNotice without notice', () => compose.contractEndsNotice('€ 68', '1 Jun', 0, 'nl'), '€ 68 per maand · loopt af 1 jun'],
  ['contractMonthly', () => compose.contractMonthly('€ 52', 'nl'), '€ 52 per maand · maandelijks opzegbaar'],
  ['perMonthNote (English note)', () => compose.perMonthNote('€ 145', '30 days notice', 'nl'), '€ 145 per maand · opzegtermijn 30 dagen'],
  ['monthlyOnDay 24', () => compose.monthlyOnDay(24, 'nl'), 'maandelijks, 24e'],
  ['monthlyOnDay 1', () => compose.monthlyOnDay(1, 'nl'), 'maandelijks, 1e'],
  ['commitmentMonthlyOnDay (demo)', () => compose.commitmentMonthlyOnDay('Housing association', 24, 'nl'), 'Woningstichting · maandelijks, 24e'],
  ['commitmentMonthlyOnDay (a name)', () => compose.commitmentMonthlyOnDay('Eneco', 1, 'nl'), 'Eneco · maandelijks, 1e'],
  ['perPeriodRange', () => compose.perPeriodRange('€ 1.120', '24 Aug', '23 Sep', 'nl'), '€ 1.120 per periode · 24 aug – 23 sep'],
  ['perMonthOnTrack', () => compose.perMonthOnTrack('€ 300', 'nl'), '€ 300 per maand · op koers'],
  ['outstandingAtProvider (demo)', () => compose.outstandingAtProvider('€ 412', 1, '5 Oct', 'nl'), '€ 412 bij 1 aanbieder · volgende termijn 5 okt'],
  ['outstandingAtProvider 2', () => compose.outstandingAtProvider('€ 900', 2, '1 Nov', 'nl'), '€ 900 bij 2 aanbieders · volgende termijn 1 nov'],
  ['contractsSummary (demo)', () => compose.contractsSummary(5, 1, 'nl'), '5 contracten · 1 loopt binnenkort af'],
  ['contractsSummary 1', () => compose.contractsSummary(1, 0, 'nl'), '1 contract · 0 loopt binnenkort af'],
  ['contractsSummary 4', () => compose.contractsSummary(4, 2, 'nl'), '4 contracten · 2 loopt binnenkort af'],
  ['incomeMonthlyOnDay', () => compose.incomeMonthlyOnDay('€ 3.300', 24, 'nl'), '€ 3.300 per maand · salarisdag de 24e'],
  ['yearlyInMonth (demo)', () => compose.yearlyInMonth('May', true, 'nl'), 'jaarlijks, mei'],
  ['yearlyInMonth unconfirmed (demo)', () => compose.yearlyInMonth('December', false, 'nl'), 'jaarlijks, december · niet bevestigd'],
  ['yearlyInMonth (alt)', () => compose.yearlyInMonth('March', true, 'nl'), 'jaarlijks, maart'],
  ['savingsGoalSub', () => compose.savingsGoalSub('NL•• •••• 5678', 'Buffer', 'nl'), 'NL•• •••• 5678 · spaardoel Buffer'],
  ['rangeVsPrevious', () => compose.rangeVsPrevious('24 Aug', '23 Sep', 'nl'), '24 aug – 23 sep tegenover de vorige periode'],
  ['ofLimitOnTrack fine', () => compose.ofLimitOnTrack('€ 480', 'fine', 'nl'), 'van € 480 · op schema'],
  ['ofLimitOnTrack tight', () => compose.ofLimitOnTrack('€ 300', 'tight', 'nl'), 'van € 300 · voor op schema'],
  ['ofLimitOnTrack over', () => compose.ofLimitOnTrack('€ 90', 'over', 'nl'), 'van € 90 · over'],
  ['withoutReceiptNote', () => compose.withoutReceiptNote('€ 12', 'nl'), '€ 12 zonder bon · scan of koppel bonnen om alles te zien'],
  ['coverage', () => compose.coverage(64, 'nl'), 'dekking 64 %'],
  ['shareOfParentVisits (demo)', () => compose.shareOfParentVisits(13, 'groceries', 9, 'nl'), '13 % van boodschappen · 9 bezoeken'],
  ['vsPreviousPeriod +', () => compose.vsPreviousPeriod('+ € 6,10', 'nl'), '+ € 6,10 vs vorige periode'],
  ['vsPreviousPeriod ±', () => compose.vsPreviousPeriod('± 0', 'nl'), '± 0 vs vorige periode'],
  ['vsPreviousPeriod −', () => compose.vsPreviousPeriod('− € 4,20', 'nl'), '− € 4,20 vs vorige periode'],
  ['median6Periods', () => compose.median6Periods('€ 41', 'nl'), 'mediaan 6 periodes € 41'],
  ['thisPeriodDays (demo)', () => compose.thisPeriodDays(21, 31, 'nl'), 'deze periode, 21 van 31 dagen'],
  ['thisPeriodDays (alt)', () => compose.thisPeriodDays(5, 30, 'nl'), 'deze periode, 5 van 30 dagen'],
  ['pctOfVariable', () => compose.pctOfVariable(40, 'nl'), '40 % van variabel'],
  ['connectionsCount 1', () => compose.connectionsCount(1, 'nl'), '1 koppeling'],
  ['connectionsCount 4', () => compose.connectionsCount(4, 'nl'), '4 koppelingen'],
  ['camtAccounts 1', () => compose.camtAccounts(1, 'nl'), '1 rekening · geen koppeling'],
  ['camtAccounts 3', () => compose.camtAccounts(3, 'nl'), '3 rekeningen · geen koppeling'],
  ['photoReceipts 3', () => compose.photoReceipts(3, 'nl'), 'scan met de camera · 3 bonnen deze periode'],
  ['photoReceipts 1', () => compose.photoReceipts(1, 'nl'), 'scan met de camera · 1 bon deze periode'],
  ['languageTheme', () => compose.languageTheme('nl', 'light', 'nl'), 'Nederlands, licht'],
  ['languageTheme dark', () => compose.languageTheme('en', 'dark', 'nl'), 'English, donker'],
  ['lastBackup today', () => compose.lastBackup('today', '14:02', 'nl'), 'laatste: vandaag 14:02'],
  ['lastBackup a date', () => compose.lastBackup('12 Sep', '08:15', 'nl'), 'laatste: 12 sep 08:15'],
  ['backupWhen yesterday', () => compose.backupWhen('yesterday', '14:00', 'nl'), 'gisteren 14:00'],
  ['backupWhen today', () => compose.backupWhen('today', '08:00', 'nl'), 'vandaag 08:00'],
  ['backupWhen a date', () => compose.backupWhen('1 Mar', '09:15', 'nl'), '1 mrt 09:15'],
  ['nibudProfileLine', () => compose.nibudProfileLine('couple', 'tot-2000', 'nl'), 'Nibud: samen, tot € 2.000'],
  ['weekdayOf', () => compose.weekdayOf('2026-09-24', 'nl'), 'donderdag'],
  ['commitmentOn', () => compose.commitmentOn('Huur', '€ 1.150', 'Thursday', 'nl'), 'Huur € 1.150 op donderdag'],
  ['balanceAfterFixed', () => compose.balanceAfterFixed('€ 1.340', 'nl'), 'Saldo na overige vaste lasten: € 1.340.'],
  ['commitmentAtRisk', () => compose.commitmentAtRisk('Huur', 'nl'), 'Huur komt in de knel'],
  ['shortOn', () => compose.shortOn('Thursday', '€ 210', 'nl'), 'Op donderdag kom je € 210 tekort. Open Kompas voor opties.'],
  ['setAsideFor', () => compose.setAsideFor('€ 250', 'Buffer', 'nl'), 'Zet € 250 apart voor Buffer.'],
  ['savingsExpectedAfter', () => compose.savingsExpectedAfter('€ 250', 'Buffer', '24 Sep', 'nl'), '€ 250 naar Buffer verwacht na 24 sep.'],
  ['incomeExpectedOn', () => compose.incomeExpectedOn('€ 3.300', 24, 'nl'), '€ 3.300 verwacht op de 24e.'],
  ['aheadOfPace', () => compose.aheadOfPace('Uit eten', 'nl'), 'Uit eten loopt voor op schema'],
  ['overBudget', () => compose.overBudget('Kleding', 'nl'), 'Kleding boven budget'],
  ['newFixedCost', () => compose.newFixedCost('Odido', '€ 27', 'nl'), 'Nieuwe vaste last gevonden: Odido € 27'],
  ['seenTimesLast', () => compose.seenTimesLast(3, '11 Sep', 'nl'), 'Gezien 3×, laatste 11 sep. Bevestig in Plan.'],
  ['notSeen', () => compose.notSeen('Huur', '€ 1.150', 'nl'), 'Huur € 1.150 niet gezien'],
  ['largeExpense', () => compose.largeExpense('Coolblue', '€ 499', 'nl'), 'Grote uitgave: Coolblue € 499'],
  ['wishDecideNow', () => compose.wishDecideNow('Sneakers', '€ 80', 'nl'), 'Sneakers € 80 — beslis nu'],
  ['reviewTodo (demo)', () => compose.reviewTodo(2, 4, 'nl'), '2 minuten. 4 transacties om in te delen.'],
  ['reviewTodo (alt)', () => compose.reviewTodo(5, 12, 'nl'), '5 minuten. 12 transacties om in te delen.'],
  ['contractEndsOn energy', () => compose.contractEndsOn('energie', 'Energie · Eneco', '1 Mar', 'nl'), 'Energiecontract loopt af op 1 mrt'],
  ['contractEndsOn insurance', () => compose.contractEndsOn('verzekering', 'Autoverzekering · ANWB', '1 Jun', 'nl'), 'Verzekering loopt af op 1 jun'],
  ['noticeUntilCompare', () => compose.noticeUntilCompare('30 Jan', 'nl'), 'Opzegtermijn tot 30 jan. Vergelijk aanbieders.'],
  ['liabilityOn', () => compose.liabilityOn('Klarna', '€ 103,00', '5 Oct', 'nl'), 'Klarna € 103,00 op 5 okt'],
  ['upcomingNotCovered', () => compose.upcomingNotCovered('Huur', 12, 'nl'), 'Huur over 12 dagen, niet gedekt'],
  ['amountExpected', () => compose.amountExpected('€ 3.300', 'nl'), '€ 3.300 verwacht.'],
  ['bankExpiresIn 3', () => compose.bankExpiresIn(3, 'nl'), 'Bankkoppeling verloopt over 3 dagen'],
  ['bankExpiresIn 12', () => compose.bankExpiresIn(12, 'nl'), 'Bankkoppeling verloopt over 12 dagen'],
  ['receiptToCheck', () => compose.receiptToCheck('Lidl', 'nl'), 'Bon van Lidl te controleren'],
  ['sourceFailing', () => compose.sourceFailing('Jumbo', 'nl'), 'Jumbo haalt geen bonnen op'],
  ['appointmentTomorrow', () => compose.appointmentTomorrow('Tandarts', '10:30', 'nl'), 'Afspraak morgen: Tandarts om 10:30'],
  ['appointmentOn', () => compose.appointmentOn('Tuesday 13 Oct', 'Tandarts', '10:30', 'nl'), 'Afspraak op dinsdag 13 okt: Tandarts om 10:30'],
  ['todoToday', () => compose.todoToday('Belasting', 'nl'), 'Vandaag regelen: Belasting'],
  ['fromMailOf', () => compose.fromMailOf('Gemeente', 'nl'), 'Uit een mail van Gemeente.'],
  ['taskWhen today', () => compose.taskWhen('today', '10:30', 'nl'), 'vandaag 10:30'],
  ['taskWhen tomorrow', () => compose.taskWhen('tomorrow', '10:30', 'nl'), 'morgen 10:30'],
  ['taskWhen a date', () => compose.taskWhen('17 Sep', '10:30', 'nl'), '17 sep 10:30'],
  ['taskOn today', () => compose.taskOn('today', 'nl'), 'vandaag'],
  ['taskOn a date', () => compose.taskOn('14 Oct', 'nl'), 'op 14 okt'],
  ['taskDue', () => compose.taskDue('14 Oct', 'nl'), 'uiterlijk 14 okt'],
  ['isPayLater', () => compose.isPayLater('Klarna', 'nl'), 'Is Klarna een dienst voor achteraf betalen?'],
  ['loginAt', () => compose.loginAt('Jumbo', 'nl'), 'Log in bij Jumbo; je komt hier vanzelf terug.'],
  ['lastSyncReceipts 12', () => compose.lastSyncReceipts('13:58', 12, 'nl'), 'laatste sync 13:58 · 12 bonnen'],
  ['lastSyncReceipts 1', () => compose.lastSyncReceipts('5 Sep', 1, 'nl'), 'laatste sync 5 sep · 1 bon'],
  ['storeConnected', () => compose.storeConnected('Jumbo', 'nl'), 'Jumbo gekoppeld'],
  ['expectedCategory (English)', () => compose.expectedCategory('Groceries', 'Coffee & snacks', 'nl'), 'Boodschappen → verwacht Koffie & snacks'],
  ['expectedCategory (stored Dutch)', () => compose.expectedCategory('Overig', 'Vervoer', 'nl'), 'Overig → verwacht Vervoer'],
  ['wishTitle', () => compose.wishTitle('Sneakers', 8000, 'nl'), 'Sneakers · € 80'],
  ['salaryReceivedSetAside', () => compose.salaryReceivedSetAside('€ 250', 'Vakantie', 'nl'), 'Salaris ontvangen. Zet € 250 apart voor Vakantie.'],
  ['amountChanged', () => compose.amountChanged('Netflix', '€ 12', '€ 13,99', 'nl'), 'Netflix: € 12 → € 13,99'],
  ['leakAlertTitle', () => compose.leakAlertTitle('Snacks & drink on receipts', '€ 71', 'nl'), 'Snacks & drank op bonnen: € 71 deze periode'],
  ['noLongerActiveQuestion', () => compose.noLongerActiveQuestion('Rent', 'nl'), 'Huur niet meer actief?'],
  ['setInactive', () => compose.setInactive('Huur', 'nl'), 'Huur op niet actief gezet'],
  ['boughtAs', () => compose.boughtAs('Kleding', 'nl'), 'Gekocht, genoteerd als Kleding'],
])('nl: %s', (_name, run, want) => {
  expect(run()).toEqual(want);
});

// The same English composers in Arabic for values outside the demo (each a rule of its own).
test.each([
  ['paydayOn', () => compose.paydayOn('24 Oct', 'ar'), 'الراتب ٢٤ أكتوبر'],
  ['notUpdatedSince 12', () => compose.notUpdatedSince(12, 'ar'), 'لم يُحدَّث منذ ١٢ يومًا'],
  ['receiptsNear', () => compose.receiptsNear(5, '1 Sep', 'ar'), 'إيصالات بلا معاملة، ± ٥ أيام حول ١ سبتمبر'],
  ['linkedTo today', () => compose.linkedTo('Jumbo', 1250, 'today', 'ar'), arText('مرتبط بـ: Jumbo ⁦١٢٫٥٠ يورو⁩ اليوم')],
  ['incomeOnPayday 21st', () => compose.incomeOnPayday('€ 2.100', 21, 'ar'), arText('⁦٢٬١٠٠ يورو⁩ في يوم ٢١')],
  ['fixedMonthlyPosts 5', () => compose.fixedMonthlyPosts('€ 900', 5, 'ar'), arText('⁦٩٠٠ يورو⁩ شهريًا، ٥ بنود')],
  ['monthlyOnDay 1', () => compose.monthlyOnDay(1, 'ar'), 'شهريًا، يوم ١'],
  ['contractEndingShort insurance', () => compose.contractEndingShort('insurance-2', '1 Jun', 'ar'), 'التأمين تنتهي ١ يونيو'],
  ['yearlyInMonth (alt)', () => compose.yearlyInMonth('March', true, 'ar'), 'سنويًا، مارس'],
  ['ofLimitOnTrack over', () => compose.ofLimitOnTrack('€ 90', 'over', 'ar'), arText('من ⁦٩٠ يورو⁩ · تجاوز')],
  ['coverage', () => compose.coverage(64, 'ar'), 'تغطية ٦٤ %'],
  ['reviewTodo 5', () => compose.reviewTodo(5, 12, 'ar'), '٥ دقائق. ١٢ معاملات للتصنيف.'],
  ['shortOn', () => compose.shortOn('Monday', '€ 40', 'ar'), arText('يوم الاثنين ستنقصك ⁦٤٠ يورو⁩. افتح كومباس للخيارات.')],
  ['backupWhen a date', () => compose.backupWhen('1 Mar', '09:15', 'ar'), '١ مارس ٠٩:١٥'],
  ['taskOn a date', () => compose.taskOn('14 Oct', 'ar'), 'في ١٤ أكتوبر'],
])('ar (non-demo): %s', (_name, run, want) => {
  expect(run()).toEqual(want);
});

test('receiptSourcesState without a language uses the session language (Arabic comma)', () => {
  const { receiptSourcesState } = require('../compose');
  const states = [{ label: 'Lidl', on: true }, { label: 'AH', on: false }];
  const { useSession } = require('@/state/session');
  const lang = useSession.getState().lang;
  try {
    useSession.setState({ lang: 'ar' });
    expect(receiptSourcesState(states)).toBe('Lidl ✓، AH –');
    useSession.setState({ lang: 'en' });
    expect(receiptSourcesState(states)).toBe('Lidl ✓, AH –');
  } finally { useSession.setState({ lang }); }
});

import { alertCopy } from '../copy';
import { arText } from '@/test-utils/arabic';
const P: Record<string, Record<string, string | number | boolean | null>> = {
  daily_allowance: { perDayEuros: 23, daysLeft: 11, fixedCovered: true },
  commitment_due: { label: 'Huur', amountCents: 115000, dueDate: '2026-09-17', balanceAfterCents: 134000 },
  commitment_risk: { label: 'Huur', dueDate: '2026-09-17', shortCents: 21000 },
  payday_save: { saveCents: 25000, goal: 'Buffer' },
  savings_not_moved: { saveCents: 25000, goal: 'Buffer', since: '2026-08-24' },
  income_missing: { expectedCents: 330000, expectedDay: 24 },
  pace_warn: { label: 'Kleding', spentCents: 12000, limitCents: 15000 },
  over_budget: { label: 'Uit eten', spentCents: 9600, limitCents: 9000 },
  budget_alert: { label: 'Groceries', spentCents: 32000, limitCents: 40000, percent: 80 },
  leak_summary: { label: 'Coffee Company', totalCents: 8100, count: 9, medianCents: 900 },
  new_recurring: { label: 'Disney+', amountCents: 899, seen: 3, lastDate: '2026-09-11' },
  commitment_missing: { label: 'Ziggo', amountCents: 5200, expectedDate: '2026-09-10' },
  unusual_transaction: { label: 'Albert Heijn', amountCents: -12000, medianCents: 4500 },
  large_transaction: { label: 'Garage', amountCents: -30000 },
  wish_decide: { label: 'Sneakers', amountCents: 8000, fits: true, perDayEuros: 23 },
  weekly_review: { todo: 4, minutes: 2 },
  contract_expiring: { label: 'Energie · Eneco', kind: 'energie', endDate: '2027-03-01', deadline: '2027-01-30' },
  liability_due: { label: 'Klarna', amountCents: 3433, date: '2026-10-05' },
  calendar_upcoming: { label: 'APK & onderhoud', amountCents: 40000, date: '2026-10-07', days: 24 },
  bank_session_expiring: { provider: 'ABN AMRO', days: 3, expired: false },
  receipt_source_failing: { source: 'Lidl Plus' },
  cycle_summary: { start: '2026-07-24', end: '2026-08-23', incomeCents: 245000, spentCents: 230000, savedCents: 15000 },
  stale_data: { days: 4 },
  purchase_pending_stale: { merchant: 'bol.com', cents: 10300, purchaseId: 1 },
  commitment_price_rise: { commitmentId: 1, label: 'Netflix', fromCents: 1399, toCents: 1599 },
  commitment_amount_changed: { label: 'Netflix', fromCents: 1200, toCents: 1399 },
  refund_received: { merchant: 'Zalando', cents: 3995, purchasedAt: '2026-09-02' },
  mail_account_expired: { address: 'j•••@gmail.com' },
  task_urgent: { taskId: 2, title: 'Machtiging terugsturen', sender: 'post@utrecht.nl', startsAt: null, kind: 'action' },
  appointment_soon: { taskId: 1, title: 'Controle tandarts', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-13T10:30', kind: 'appointment' },
  paylater_question: { merchantKey: 'iban:NL12DEUT0265186420', payee: 'Klarna Bank AB', label: 'Klarna' },
  invoice_match_question: { commitmentId: 3, label: 'Energie', fromCents: 8500, toCents: 9700, sender: 'Vattenfall', pair: 'invoice:VATTENFALL KLANTENSERVICE:3' },
  payment_method_question: { purchaseId: 4, shop: 'Zalando', cents: 8995, debt: 'klarna', direct: 'card', plan: null },
  refund_match_question: { purchaseId: 4, shop: 'Zalando', purchasedAt: '2026-09-03', cents: 3000, day: '2026-09-18' },
  wish_match_question: { wishId: 2, transactionId: 7, payee: 'Zalando', wish: 'Nike Air Max' },
  share_ended: { commitmentId: 1, label: 'Netflix', cadence: 'monthly' },
  share_again_question: { commitmentId: 1, label: 'Netflix', day: '2026-09-12' },
  share_end_question: { commitmentId: 2, label: 'Ziggo', endDate: '2026-08-31' },
  share_twice_question: { commitmentId: 3, label: 'Rent', name: 'Sara', out: true },
  settle_question: { name: 'Sara', cents: 8640, day: '2026-09-12', from: 'S. Example' },
  settle_recorded: { shareId: 's', name: 'Sara', cents: 4500 },
};
test('§10 designs in Dutch and English', () => {
  expect(alertCopy('daily_allowance', { perDayEuros: 23, daysLeft: 11, fixedCovered: true }, 'nl')).toEqual({ title: '€ 23 vandaag', body: 'Nog 11 dagen tot salaris. Vaste lasten zijn gedekt.', action: null });
  expect(alertCopy('daily_allowance', { perDayEuros: 23, daysLeft: 11, fixedCovered: true }, 'en').body).toBe('11 days to payday. Fixed costs are covered.');
  expect(alertCopy('contract_expiring', { label: 'Energie · Eneco', kind: 'energie', endDate: '2027-03-01', deadline: '2027-01-30' }, 'nl')).toEqual({ title: 'Energie loopt af op 1 mrt', body: 'Opzegtermijn tot 30 jan. Vergelijk aanbieders.', action: null });
  expect(alertCopy('bank_session_expiring', { provider: 'abnamro', days: 3, expired: false }, 'nl')).toEqual({ title: 'Bankkoppeling verloopt over 3 dagen', body: 'Vernieuw je toestemming in Instellingen.', action: 'Vernieuwen' });
  expect(alertCopy('commitment_due', P.commitment_due, 'nl').title).toBe('Huur € 1.150 op donderdag');
  expect(alertCopy('commitment_risk', P.commitment_risk, 'nl')).toEqual({ title: 'Huur komt in de knel', body: 'Op donderdag kom je € 210 tekort. Open Kompas voor opties.', action: 'Open' });
  expect(alertCopy('payday_save', P.payday_save, 'nl')).toEqual({ title: 'Inkomen verwacht vandaag', body: 'Zet € 250 apart voor Buffer.', action: 'Open ABN AMRO' });
  expect(alertCopy('wish_decide', P.wish_decide, 'nl')).toEqual({ title: 'Sneakers € 80 — beslis nu', body: 'Past binnen wat je vandaag kunt uitgeven (€ 23).', action: 'Beslissen' });
  expect(alertCopy('weekly_review', P.weekly_review, 'nl').body).toBe('2 minuten. 4 transacties om in te delen.');
  expect(alertCopy('stale_data', { days: 3 }, 'nl').title).toBe('Kompas is 3 dagen niet bijgewerkt');
});

// Clarity C6 (P-12): a yearly cost has money set aside, so its notice says what is due and when, in the words of a due fixed cost, and no longer "not covered".
test('calendar_upcoming: the amount and the day, in nl, en and ar', () => {
  const p = { label: 'Fietsfonds', amountCents: 40000, date: '2026-10-05', days: 24 };
  expect(alertCopy('calendar_upcoming', p, 'en')).toEqual({ title: 'Fietsfonds €400 on 5 Oct', body: '€400 expected.', action: null });
  expect(alertCopy('calendar_upcoming', p, 'nl')).toEqual({ title: 'Fietsfonds € 400 op 5 okt', body: '€ 400 verwacht.', action: null });
  expect(alertCopy('calendar_upcoming', p, 'ar').title).toMatch(/Fietsfonds.*٤٠٠.*في ٥ أكتوبر/);
});

// Phase 6c: the mail alerts in the prototype's own inbox copy (4-insights-settings.html), for any amount.
test('mail alerts read like the prototype inbox in all three languages', () => {
  expect(alertCopy('purchase_pending_stale', P.purchase_pending_stale, 'nl')).toEqual({ title: 'bol.com € 103 niet gezien op je bankrekening', body: 'Betaald met cadeaukaart of contant? Anders vervalt de bon.', action: null });
  expect(alertCopy('purchase_pending_stale', { merchant: 'Coolblue', cents: 30900 }, 'en').title).toBe('Coolblue €309 not seen on your bank account');
  expect(alertCopy('purchase_pending_stale', { merchant: 'Coolblue', cents: 30900 }, 'ar').title).toBe(arText('Coolblue ⁦٣٠٩ يورو⁩ لم يظهر في حسابك البنكي'));
  expect(alertCopy('commitment_amount_changed', P.commitment_amount_changed, 'nl')).toEqual({ title: 'Netflix: € 12 → € 13,99', body: 'Nieuwe factuur via e-mail. Vaste last bijgewerkt.', action: null });
  expect(alertCopy('commitment_amount_changed', { label: 'Spotify', fromCents: 1099, toCents: 1199 }, 'en')).toEqual({ title: 'Spotify: €10.99 → €11.99', body: 'New invoice via e-mail. Fixed cost updated.', action: null });
  expect(alertCopy('refund_received', P.refund_received, 'nl')).toEqual({ title: 'Zalando: € 39,95 teruggestort', body: 'Verrekend met de bon van 2 sep.', action: null });
  expect(alertCopy('refund_received', { merchant: 'bol.com', cents: 1305, purchasedAt: '2026-09-11' }, 'en')).toEqual({ title: 'bol.com: €13.05 refunded', body: 'Offset against the receipt of 11 Sep.', action: null });
  expect(alertCopy('refund_received', { merchant: 'bol.com', cents: 1305, purchasedAt: '2026-09-11' }, 'ar').body).toBe('تمت التسوية مع إيصال ١١ سبتمبر.');
  expect(alertCopy('mail_account_expired', P.mail_account_expired, 'en')).toEqual({ title: 'E-mail connection expired', body: 'Renew your consent in Settings.', action: 'Renew' });
});

test('every kind has a title in all three languages, English has no Dutch left, and nothing shouts', () => {
  const DUTCH = /\b(van|voor|naar|niet|gezien|verwacht|dagen|uitgegeven|op de|loopt|boven|controleren|bijgewerkt|afgesloten)\b/;
  for (const [kind, p] of Object.entries(P)) {
    for (const lang of ['nl', 'en', 'ar'] as const) {
      const x = alertCopy(kind as never, p, lang);
      expect(x.title.length).toBeGreaterThan(0);
      expect(JSON.stringify(x)).not.toContain('!');
      if (lang === 'en') expect(`${kind}: ${x.title} ${x.body}`).not.toMatch(DUTCH);
    }
  }
});

// Clarity C8, fix round 3 (G-2, H-3), as drawn in inbox-share-ended.
test('a sharing that ended, the question when it is paid after all, and the one about a cost whose end nobody saw, in nl, en and ar', () => {
  const of = (kind: 'share_ended' | 'share_again_question' | 'share_end_question', o: object = {}) => (['en', 'nl', 'ar'] as const).map((lang) => { const x = alertCopy(kind as never, { ...P[kind], ...o }, lang); return [x.title, x.body, x.action]; });
  expect(of('share_ended')).toEqual([
    ['Netflix is no longer shared', 'It was not paid for two months.', null], ['Netflix wordt niet meer gedeeld', 'Twee maanden niet betaald.', null], [arText('لم تعد ⁨Netflix⁩ مشتركة'), 'لم تُدفع لمدة شهرين.', null],
  ]);
  expect(of('share_ended', { cadence: 'yearly' }).map((x) => x[1])).toEqual(['It was not paid when it was due.', 'Niet betaald toen het moest.', 'لم تُدفع في موعدها.']);
  expect(of('share_again_question').map((x) => x.slice(0, 2))).toEqual([
    ['Netflix was paid again on 12 Sep', 'Share it again, from that bill on?'], ['Netflix is op 12 sep weer betaald', 'Weer delen, vanaf die betaling?'], [arText('دُفعت ⁨Netflix⁩ من جديد في ١٢ سبتمبر'), 'هل تشاركها من جديد ابتداءً من تلك الدفعة؟'],
  ]);
  expect(of('share_end_question').map((x) => x.slice(0, 2))).toEqual([
    ['Has Ziggo ended?', 'It is still shared.'], ['Is Ziggo gestopt?', 'Het wordt nog gedeeld.'], ['هل انتهت Ziggo؟', 'ما زالت مشتركة.'],
  ]);
});

// Clarity C8, I-6 (a), as drawn in inbox-share-ended.
test('two members share one cost: who shares it already, what became of mine, by its own name when that is another one, in nl, en and ar', () => {
  const of = (o: object = {}) => (['en', 'nl', 'ar'] as const).map((lang) => { const x = alertCopy('share_twice_question', { ...P.share_twice_question, ...o } as never, lang); return [x.title, x.body]; });
  expect(of()).toEqual([
    ['⁨Sara⁩ shares Rent already', 'Yours is out of your plan now. Are they two costs?'], ['⁨Sara⁩ deelt Huur al', 'Die van jou staat nu niet meer in je plan. Zijn het twee aparte kosten?'],
    ['تكلفة ⁨الإيجار⁩ مشتركة بالفعل من ⁨Sara⁩', 'لم تعد تكلفتك في خطتك الآن. هل هما تكلفتان مختلفتان؟'],
  ]);
  expect(of({ out: false }).map((x) => x[1])).toEqual(['Yours is not shared any more. Are they two costs?', 'Die van jou wordt niet meer gedeeld. Zijn het twee aparte kosten?', 'لم تعد تكلفتك مشتركة. هل هما تكلفتان مختلفتان؟']);
  expect(of({ mine: 'Vesteda' }).map((x) => x[1]).slice(0, 2)).toEqual(['Vesteda is out of your plan now. Are they two costs?', 'Vesteda staat nu niet meer in je plan. Zijn het twee aparte kosten?']);
  expect(of({ mine: 'Vesteda', out: false }).map((x) => x[1]).slice(0, 2)).toEqual(['Vesteda is no longer shared. Are they two costs?', 'Vesteda wordt niet meer gedeeld. Zijn het twee aparte kosten?']);
});

// Clarity C8, Task 14, as drawn in inbox-settled.
test('money that came in and may settle up, another amount than was owed, two it can be from, and what was recorded by itself, in nl, en and ar', () => {
  const of = (kind: 'settle_question' | 'settle_recorded', o: object = {}) => (['en', 'nl', 'ar'] as const).map((lang) => { const x = alertCopy(kind as never, { ...P[kind], ...o }, lang); return [x.title, x.body]; });
  expect(of('settle_question').slice(0, 2)).toEqual([
    ['€86.40 came in on 12 Sep', '⁨S. Example⁩ · Is this from ⁨Sara⁩?'], ['€ 86,40 ontvangen op 12 sep', '⁨S. Example⁩ · Is dit van ⁨Sara⁩?'],
  ]);
  expect(of('settle_question')[2][1]).toBe('⁨S. Example⁩ · هل هذا من ⁨Sara⁩؟');
  expect(of('settle_question', { cents: 10000, owed: 8640 }).slice(0, 2)).toEqual([
    ['€100.00 came in, ⁨Sara⁩ owed €86.40', '⁨S. Example⁩ · Is this to settle up?'], ['€ 100,00 ontvangen, ⁨Sara⁩ was € 86,40 schuldig', '⁨S. Example⁩ · Is dit om af te rekenen?'],
  ]);
  expect(of('settle_question', { or: 'Cas', from: null }).map((x) => x[1]).slice(0, 2)).toEqual(['Is this from ⁨Sara⁩ or ⁨Cas⁩?', 'Is dit van ⁨Sara⁩ of ⁨Cas⁩?']);
  expect(of('settle_recorded').slice(0, 2)).toEqual([
    ['€45.00 from ⁨Sara⁩ recorded as settled', 'It came from the account you confirmed earlier.'], ['€ 45,00 van ⁨Sara⁩ verrekend', 'Het kwam van de rekening die je eerder bevestigde.'],
  ]);
});

// Deferred item 3: the period-close message reads the narration in the app's language when there is one.
test('cycle_summary: the narration in the app\'s language as the body, else the totals', () => {
  const { alertCopy } = require('../copy') as typeof import('../copy');
  const p = { start: '2026-08-24', end: '2026-09-23', incomeCents: 330000, spentCents: 250000, savedCents: 25000, narration_en: 'A quiet period.' };
  expect(alertCopy('cycle_summary', p, 'en').body).toBe('A quiet period.');
  expect(alertCopy('cycle_summary', p, 'nl').body).toBe(alertCopy('cycle_summary', { ...p, narration_en: null }, 'nl').body);
});

// Task 8b: the pay-later question names the payee as the bank wrote it: never translated, in every language.
test('paylater_question: "Is <payee> a pay-later provider?" in nl, en and ar, the payee verbatim', () => {
  const p = { merchantKey: 'name:BOODSCHAPPEN KREDIET', payee: 'Boodschappen Krediet voor later', label: 'Boodschappen Krediet voor later' };
  expect(alertCopy('paylater_question', p, 'nl')).toEqual({ title: 'Is Boodschappen Krediet voor later een dienst om later te betalen?', body: 'Dan komen de betalingen onder Openstaand.', action: null });
  expect(alertCopy('paylater_question', p, 'en')).toEqual({ title: 'Is Boodschappen Krediet voor later a pay-later provider?', body: 'If so, its payments go under Outstanding.', action: null });
  expect(alertCopy('paylater_question', p, 'ar')).toEqual({ title: 'هل Boodschappen Krediet voor later خدمة للدفع لاحقًا؟', body: 'إن كان كذلك، تُسجَّل مدفوعاته ضمن المستحق.', action: null });
});

// Jev everywhere H2: the invoice question names the fixed cost as stored (translated like any stored label) and the
// sender verbatim; the amount in the language's own notation.
test('invoice_match_question: "Does this invoice of € … belong to <fixed cost>?" in nl, en and ar', () => {
  const p = P.invoice_match_question;
  expect(alertCopy('invoice_match_question', p, 'nl')).toEqual({ title: 'Hoort deze factuur van € 97 bij Energie?', body: 'Uit een mail van Vattenfall.', action: null });
  expect(alertCopy('invoice_match_question', p, 'en')).toEqual({ title: 'Does this invoice of €97 belong to Energy?', body: 'In an e-mail from Vattenfall.', action: null });
  expect(alertCopy('invoice_match_question', { ...p, toCents: 9745 }, 'en').title).toBe('Does this invoice of €97.45 belong to Energy?');
  expect(alertCopy('invoice_match_question', p, 'ar')).toEqual({ title: arText('هل تعود هذه الفاتورة بقيمة ⁦٩٧ يورو⁩ إلى الطاقة؟'), body: 'في بريد إلكتروني من Vattenfall.', action: null });
});

// Jev everywhere M3–M5: shop, payee and wish names verbatim (never translated), amounts and days per language.
test('payment_method_question, refund_match_question and wish_match_question in nl, en and ar', () => {
  expect(alertCopy('payment_method_question', P.payment_method_question, 'en')).toEqual({ title: 'How did you pay at Zalando (€89.95)?', body: 'If not yet paid, it goes under Outstanding.', action: null });
  expect(alertCopy('payment_method_question', P.payment_method_question, 'nl')).toEqual({ title: 'Hoe heb je betaald bij Zalando (€ 89,95)?', body: 'Als je nog niet hebt betaald, komt het onder Openstaand.', action: null });
  expect(alertCopy('payment_method_question', P.payment_method_question, 'ar')).toEqual({ title: arText('كيف دفعت لدى Zalando (⁦٨٩٫٩٥ يورو⁩)؟'), body: 'إن لم تدفع بعد، يُضاف إلى المستحق.', action: null });
  expect(alertCopy('refund_match_question', P.refund_match_question, 'en')).toEqual({ title: 'Does this refund of €30 belong to Zalando on 3 Sep?', body: 'If so, it is offset against that receipt.', action: null });
  expect(alertCopy('refund_match_question', P.refund_match_question, 'nl')).toEqual({ title: 'Hoort deze terugbetaling van € 30 bij Zalando van 3 sep?', body: 'Dan wordt het verrekend met die bon.', action: null });
  expect(alertCopy('refund_match_question', P.refund_match_question, 'ar')).toEqual({ title: arText('هل يعود هذا الاسترداد بقيمة ⁦٣٠ يورو⁩ إلى Zalando بتاريخ ٣ سبتمبر؟'), body: 'إن كان كذلك، تتم تسويته مع ذلك الإيصال.', action: null });
  expect(alertCopy('wish_match_question', P.wish_match_question, 'en')).toEqual({ title: 'Is this payment to Zalando your Nike Air Max?', body: 'If so, the wish is marked as bought.', action: null });
  expect(alertCopy('wish_match_question', P.wish_match_question, 'nl')).toEqual({ title: 'Is deze betaling aan Zalando je Nike Air Max?', body: 'Dan staat de wens op gekocht.', action: null });
  expect(alertCopy('wish_match_question', P.wish_match_question, 'ar')).toEqual({ title: 'هل هذه الدفعة إلى Zalando هي Nike Air Max؟', body: 'إن كان كذلك، تُسجَّل الأمنية كمشتراة.', action: null });
  // A Dutch shop or wish name stays as written in every language.
  expect(alertCopy('wish_match_question', { ...P.wish_match_question, payee: 'Fietsenwinkel De Wit', wish: 'fiets voor Sanne' }, 'en').title).toBe('Is this payment to Fietsenwinkel De Wit your fiets voor Sanne?');
});

// C10: the budget sentences at 80 and 100 percent; the category name isolated in Arabic.
test('budget_alert reads in en, nl and ar, at 80 % and when used up', () => {
  const at80 = { label: 'Fietsfonds', spentCents: 32000, limitCents: 40000, percent: 80 };
  const used = { label: 'Fietsfonds', spentCents: 40000, limitCents: 40000, percent: 100 };
  expect(alertCopy('budget_alert', at80, 'en')).toEqual({ title: 'Fietsfonds is at 80 % of its budget', body: '€320 of €400 spent.', action: null });
  expect(alertCopy('budget_alert', at80, 'nl')).toEqual({ title: 'Budget Fietsfonds is voor 80 % gebruikt', body: '€ 320 van € 400 uitgegeven.', action: null });
  expect(alertCopy('budget_alert', at80, 'ar').title).toBe(arText('بلغت ميزانية \u2068Fietsfonds\u2069 نسبة ٨٠٪'));
  expect(alertCopy('budget_alert', used, 'en').title).toBe('Fietsfonds has used its budget');
  expect(alertCopy('budget_alert', used, 'nl').title).toBe('Budget Fietsfonds is op');
  expect(alertCopy('budget_alert', used, 'ar').title).toBe(arText('نفدت ميزانية \u2068Fietsfonds\u2069'));
});

test.each([
  [2, 'Bank connection expires in 2 days', 'Bankkoppeling verloopt over 2 dagen'],
  [1, 'Bank connection expires in 1 day', 'Bankkoppeling verloopt over 1 dag'],
  [0, 'Bank connection ends today', 'Bankkoppeling eindigt vandaag'],
])('the consent with %i days left', (days, en, nl) => {
  const title = (lang: 'en' | 'nl' | 'ar') => alertCopy('bank_session_expiring', { provider: 'abnamro', days, expired: false }, lang).title;
  expect([title('en'), title('nl')]).toEqual([en, nl]);
  if (days < 2) expect(title('ar')).toBe(days ? 'ربط البنك ينتهي بعد يوم واحد' : 'ربط البنك ينتهي اليوم');
});

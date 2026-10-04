import { buildPlanHub } from '../usePlan';
import { buildFixed } from '../useFixed';
import { buildFixedDetail } from '../useFixedDetail';
import { buildBudgets } from '../useBudgets';
import { buildProvisions } from '../useProvisions';
import { buildGoals } from '../useGoals';
import { buildIncome } from '../useIncome';
import { buildLiabilities } from '../useLiabilities';
import { buildContracts } from '../useContracts';
import { buildWishlist } from '../useWishlist';
import { buildConfirmQueue } from '../useConfirmQueue';
import { buildWhatIf } from '../useWhatIf';
import { buildProposal } from '../useProposal';
import { fixture } from '@/data/demo/fixture';
import { demoAnalytics } from '@/data/demo/analytics';
import { DEMO_NOW } from '@/lib/clock';
import { fixtureViews } from './views';
import { arText } from '@/test-utils/arabic';

test('plan hub rows carry the prototype values', () => {
  const m = buildPlanHub({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.counts).toEqual({ fixed: 12, income: 2, senders: 2 });
  expect(m.rows.map((r) => r.value)).toEqual(['€ 3.300 op de 24e', '€ 1.830 per maand, 14 posten', '€ 165 per maand opzij', 'Buffer 32 %', '€ 1.120 per periode', '€ 329 geparkeerd', '€ 412', 'Energie loopt af 1 mrt']);
  expect(m.preview).toHaveLength(3);
  // R3 fix #2.
  const en = buildPlanHub({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'en' });
  expect(en.rows.map((r) => r.value)).toEqual(['€3,300 on the 24th', '€1,830 per month, 14 items', '€165 per month set aside', 'Buffer 32 %', '€1,120 per period', '€329 parked', '€412', 'Energy ends 1 Mar']);
  // task-5-fix3.md item 1.
  const ar = buildPlanHub({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'ar' });
  expect(ar.rows.map((r) => r.value)).toEqual([arText('⁦٣٬٣٠٠ يورو⁩ في يوم ٢٤'), arText('⁦١٬٨٣٠ يورو⁩ شهريًا، ١٤ بندًا'), arText('⁦١٦٥ يورو⁩ شهريًا جانبًا'), 'الاحتياطي ٣٢ %', arText('⁦١٬١٢٠ يورو⁩ في الفترة'), arText('⁦٣٢٩ يورو⁩ مؤجَّلة'), arText('٤١٢ يورو'), 'الطاقة تنتهي ١ مارس']);
});
test('fixed costs grouped by category with paid/expected labels, every row in the prototype order (3-scan-plan.html:113-131)', () => {
  const m = buildFixed({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.summary).toBe('€ 1.830 per maand · deze periode betaald € 680, nog € 1.150');
  expect(m.groups.map((g) => g.title)).toEqual(['Wonen', 'Verzekeringen', 'Abonnementen']);
  expect(m.groups.map((g) => g.rows.map((r) => [r.label, r.day, r.cadenceLabel, r.status.text]))).toEqual([
    [
      ['Huur', 24, 'maandelijks, 24e', 'verwacht 24 sep'],
      ['Energie · Eneco', 1, 'maandelijks, 1e', 'betaald 1 sep'],
      ['Gemeente', null, 'per kwartaal', '2 periodes niet gezien'],
    ],
    [
      ['Zorgverzekering', 28, 'maandelijks, 28e', 'verwacht 28 sep'],
      ['Autoverzekering', 3, 'maandelijks, 3e', 'betaald 3 sep'],
    ],
    [
      ['Ziggo', 10, 'maandelijks, 10e', 'betaald 10 sep'],
      ['Odido', 15, 'maandelijks, 15e', 'verwacht 15 sep'],
      ['Sportschool', 1, 'maandelijks, 1e', 'betaald 1 sep'],
      ['Netflix', 6, 'maandelijks, 6e', 'betaald 6 sep'],
      ['Spotify', 9, 'maandelijks, 9e', 'betaald 9 sep'],
    ],
  ]);
  // R3 fix #2 — every day's own dictionary literal (not just the demo's original 24e) translates.
  const en = buildFixed({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'en' });
  expect(en.groups.flatMap((g) => g.rows.map((r) => r.cadenceLabel))).toEqual([
    'monthly, 24th', 'monthly, 1st', 'quarterly',
    'monthly, 28th', 'monthly, 3rd',
    'monthly, 10th', 'monthly, 15th', 'monthly, 1st', 'monthly, 6th', 'monthly, 9th',
  ]);
  // task-5-fix3.md item 1.
  const ar = buildFixed({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'ar' });
  expect(ar.groups.flatMap((g) => g.rows.map((r) => r.cadenceLabel))).toEqual([
    'شهريًا، يوم ٢٤', 'شهريًا، يوم ١', 'كل ربع سنة',
    'شهريًا، يوم ٢٨', 'شهريًا، يوم ٣',
    'شهريًا، يوم ١٠', 'شهريًا، يوم ١٥', 'شهريًا، يوم ١', 'شهريًا، يوم ٦', 'شهريًا، يوم ٩',
  ]);
});
test('budgets table, every row in the prototype BUDGETS order', () => {
  const m = buildBudgets({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.total).toBe('€ 1.120 per periode · 24 aug – 23 sep');
  expect(m.rows.map((r) => [r.label, r.nibud, r.median, r.limit])).toEqual([
    ['Boodschappen', '€ 420', '€ 540', '€ 480'],
    ['Uit eten', '€ 60', '€ 110', '€ 90'],
    ['Bezorgd', '—', '€ 58', '€ 60'],
    ['Koffie & snacks', '—', '€ 38', '€ 40'],
    ['Vervoer', '€ 110', '€ 95', '€ 120'],
    ['Kleding', '€ 70', '€ 120', '€ 150'],
    ['Overig', '—', '€ 40', '€ 80'],
  ]);
  // R3 fix #2.
  const en = buildBudgets({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'en' });
  expect(en.total).toBe('€1,120 per period · 24 Aug – 23 Sep');
  expect(en.rows.map((r) => r.label)).toEqual(['Groceries', 'Eating out', 'Delivery', 'Coffee & snacks', 'Transport', 'Clothing', 'Other']);
  // task-5-fix3.md item 1.
  const ar = buildBudgets({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'ar' });
  expect(ar.total).toBe(arText('⁦١٬١٢٠ يورو⁩ في الفترة · ٢٤ أغسطس – ٢٣ سبتمبر'));
  expect(ar.rows.map((r) => r.label)).toEqual(['البقالة', 'الأكل خارج المنزل', 'التوصيل', 'القهوة والوجبات الخفيفة', 'المواصلات', 'الملابس', 'أخرى']);
});
test('provisions month strip and rows (prototype/parts/3-scan-plan.html:141,146-149)', () => {
  const v = fixtureViews(fixture);
  const m = buildProvisions({ now: DEMO_NOW, lang: 'nl', demo: true, provisionsCents: v.provisionsCents, provisions: v.provisions, calendarEvents: v.calendarEvents });
  expect(m.meta).toBe('€ 165 per maand opzij');
  expect(m.months.filter((mo) => mo.on).map((mo) => mo.label)).toEqual(['jan', 'mrt', 'apr', 'mei', 'jul', 'nov', 'dec']);
  expect(m.rows.map((r) => r.label)).toEqual(['Vakantie', 'Eigen risico', 'APK & onderhoud', 'Vakantiegeld']);
  expect(m.rows.map((r) => r.meta)).toEqual(['juli · € 1.200 per jaar', 'januari · € 385 per jaar', 'april · € 400 per jaar', 'mei · inkomen']);
  expect(m.rows.map((r) => r.amountText)).toEqual(['€ 100 /mnd', '€ 32 /mnd', '€ 33 /mnd', '+ € 1.960']);
  expect(m.rows.map((r) => r.coveredLabel)).toEqual(['gedekt', 'gedekt', 'niet gedekt', null]);
  // review fix (2026-09-23): `covered` is the raw boolean the chip's status colour reads — the screen
  // must not re-derive it by string-comparing coveredLabel against a translated "niet gedekt".
  expect(m.rows.map((r) => r.covered)).toEqual([true, true, false, null]);
  // task-7-brief.md: id (provision id for cost rows, calendar event id for the income row) — the
  // screen's own pressable/non-pressable split (3-scan-plan.html:146-149) keys off this.
  expect(m.rows.map((r) => r.id)).toEqual([1, 2, 3, 4]);
  // R3 fix #2: at least one localised-content assertion per builder.
  const en = buildProvisions({ now: DEMO_NOW, lang: 'en', demo: true, provisionsCents: v.provisionsCents, provisions: v.provisions, calendarEvents: v.calendarEvents });
  expect(en.rows.map((r) => r.meta)).toEqual(['July · €1,200 per year', 'January · €385 per year', 'April · €400 per year', 'May · income']);
  expect(en.rows.map((r) => r.coveredLabel)).toEqual(['covered', 'covered', 'not covered', null]);
  // task-5-fix3.md item 1.
  const ar = buildProvisions({ now: DEMO_NOW, lang: 'ar', demo: true, provisionsCents: v.provisionsCents, provisions: v.provisions, calendarEvents: v.calendarEvents });
  expect(ar.rows.map((r) => r.meta)).toEqual([arText('يوليو · ⁦١٬٢٠٠ يورو⁩ في السنة'), arText('يناير · ⁦٣٨٥ يورو⁩ في السنة'), arText('أبريل · ⁦٤٠٠ يورو⁩ في السنة'), 'مايو · دخل']);
  expect(ar.rows.map((r) => r.coveredLabel)).toEqual(['مغطّى', 'مغطّى', 'غير مغطّى', null]);
});
test('outside demo the fixed-cost edit sheet gets this commitment, with no demo history', () => {
  const v = fixtureViews(fixture);
  const m = buildFixedDetail({ now: DEMO_NOW, lang: 'nl', demo: false, commitments: v.commitments, series: [], paidThisCycle: null }, 1)!;
  expect(m.candidate).toEqual({ name: 'Huur', amountCents: m.amountCents, cadence: 'monthly', day: 24, categoryLabel: expect.any(String), categoryKey: m.categoryKey, seen: [] });
});

test('fixed cost detail (Huur, prototype/parts/4b-extra-screens.html:191-206)', () => {
  const v = fixtureViews(fixture);
  const m = buildFixedDetail({ now: DEMO_NOW, lang: 'nl', demo: true, commitments: v.commitments, series: demoAnalytics.fixedSeries, paidThisCycle: null }, 1);
  expect(m).toEqual(expect.objectContaining({
    label: 'Huur',
    provider: 'Housing association',
    meta: 'Woningstichting · maandelijks, 24e',
    amountCents: 115000,
    status: { text: 'verwacht 24 sep', tone: 'fine' },
    categoryKey: 'wonen',
    categoryLabel: 'Wonen',
    seriesCaption: '12 maanden · € 1.100 → € 1.150 sinds juli (+ 4,5 %)',
    contract: { label: 'Huurcontract', sub: 'onbepaalde tijd · opzegtermijn 1 maand' },
  }));
  expect(m!.history.map((h) => [h.date, h.amountCents])).toEqual([
    ['24 aug', 115000],
    ['24 jul', 115000],
    ['24 jun', 110000],
  ]);
  // fix #6: a matching in-cycle transaction flips status to "betaald" — same `fine` chip tone as
  // "verwacht" (task-5-fix3.md item 5: the prototype only shows one static state, styled `chip fine`;
  // no second tone to invent).
  const paid = buildFixedDetail({ now: DEMO_NOW, lang: 'nl', demo: true, commitments: v.commitments, series: demoAnalytics.fixedSeries, paidThisCycle: { iso: '2026-08-24', cents: 115000 } }, 1);
  expect(paid!.status).toEqual({ text: 'betaald 24 aug', tone: 'fine' });
  // R3 fix #2.
  const en = buildFixedDetail({ now: DEMO_NOW, lang: 'en', demo: true, commitments: v.commitments, series: demoAnalytics.fixedSeries, paidThisCycle: null }, 1);
  expect(en!.meta).toBe('Housing association · monthly, 24th');
  expect(en!.contract).toEqual({ label: 'Rental contract', sub: 'indefinite · 1 month notice' });
  expect(en!.history.map((h) => h.date)).toEqual(['24 Aug', '24 Jul', '24 Jun']);
  // task-5-fix3.md item 1.
  const ar = buildFixedDetail({ now: DEMO_NOW, lang: 'ar', demo: true, commitments: v.commitments, series: demoAnalytics.fixedSeries, paidThisCycle: null }, 1);
  expect(ar!.meta).toBe('جمعية الإسكان · شهريًا، يوم ٢٤');
  expect(ar!.contract).toEqual({ label: 'عقد الإيجار', sub: 'غير محدد المدة · مهلة إلغاء شهر' });
  expect(ar!.history.map((h) => h.date)).toEqual(['٢٤ أغسطس', '٢٤ يوليو', '٢٤ يونيو']);
  // Final-review M6: Huur keeps the prototype's "HW" and its own dialog literals ...
  expect([m!.initials, m!.inactiveTitle, m!.inactiveToast]).toEqual(['HW', 'Huur niet meer actief?', 'Huur op niet actief gezet']);
  expect([en!.inactiveTitle, en!.inactiveToast]).toEqual(['Rent no longer active?', 'Rent set to inactive']);
  expect([ar!.inactiveTitle, ar!.inactiveToast]).toEqual(['الإيجار لم يعد نشطًا؟', 'الإيجار غير نشط الآن']);
});
test('fixed cost detail for any other commitment: own initials, dialog text, no Huur demo caption; unknown id is null (M6)', () => {
  const v = fixtureViews(fixture);
  const netflix = buildFixedDetail({ now: DEMO_NOW, lang: 'en', demo: true, commitments: v.commitments, series: [], paidThisCycle: null }, 9)!;
  expect(netflix.label).toBe('Netflix');
  expect(netflix.initials).toBe('N');
  expect(netflix.seriesCaption).toBe('');
  expect(netflix.history).toEqual([]);
  expect(netflix.contract).toBeNull();
  expect([netflix.inactiveTitle, netflix.inactiveToast]).toEqual(['Netflix no longer active?', 'Netflix set to inactive']);
  const energieAr = buildFixedDetail({ now: DEMO_NOW, lang: 'ar', demo: true, commitments: v.commitments, series: [], paidThisCycle: null }, 2)!;
  expect(energieAr.inactiveTitle).toBe(`${energieAr.label} لم يعد نشطًا؟`);
  expect(buildFixedDetail({ now: DEMO_NOW, lang: 'nl', demo: true, commitments: v.commitments, series: [], paidThisCycle: null }, Number('onbekend'))).toBeNull();
});
test('goals: buffer split and after-buffer note (prototype/parts/3-scan-plan.html:160,166)', () => {
  const v = fixtureViews(fixture);
  const m = buildGoals({ now: DEMO_NOW, lang: 'nl', goals: v.goals });
  expect(m.buffer).toMatchObject({ label: 'Buffer', valueText: '€ 960', pct: 32, meta: 'van € 3.000 · 32 %', note: '€ 250 per maand · op koers' });
  expect(m.afterBuffer).toMatchObject([{ id: 2, label: 'Nieuwe laptop', sub: '€ 1.400 · na buffer', valueCents: 0 }]);
  expect(m.afterBuffer[0].edit).toMatchObject({ id: 2, label: 'Nieuwe laptop', targetCents: 140000 }); // U6: the row carries its own edit target
  // R3 fix #2.
  const en = buildGoals({ now: DEMO_NOW, lang: 'en', goals: v.goals });
  expect(en.buffer).toMatchObject({ label: 'Buffer', valueText: '€960', pct: 32, meta: 'of €3,000 · 32 %', note: '€250 per month · on track' });
  expect(en.afterBuffer).toMatchObject([{ id: 2, label: 'New laptop', sub: '€1,400 · after buffer', valueCents: 0 }]);
  // task-5-fix3.md item 1.
  const ar = buildGoals({ now: DEMO_NOW, lang: 'ar', goals: v.goals });
  expect(ar.buffer).toMatchObject({ label: 'الاحتياطي', valueText: arText('٩٦٠ يورو'), pct: 32, meta: arText('من ⁦٣٬٠٠٠ يورو⁩ · ٣٢ %'), note: arText('⁦٢٥٠ يورو⁩ شهريًا · على المسار') });
  expect(ar.afterBuffer).toMatchObject([{ id: 2, label: 'حاسوب محمول جديد', sub: arText('⁦١٬٤٠٠ يورو⁩ · بعد الاحتياطي'), valueCents: 0 }]);
});
test('income sources and seen list, in the prototype order (prototype/parts/4b-extra-screens.html:173-176)', () => {
  const v = fixtureViews(fixture);
  const m = buildIncome({ now: DEMO_NOW, lang: 'nl', payday: v.payday, incomeSources: v.incomeSources, incomeSeen: v.incomeSeen });
  expect(m.meta).toBe('€ 3.300 per maand · salarisdag de 24e');
  expect(m.sources.map((s) => [s.name, s.initials, s.meta])).toEqual([
    ['Salaris · Werkgever B.V.', 'WB', 'maandelijks, 24e'],
    ['Vakantiegeld', 'VG', 'jaarlijks, mei'],
    ['13e maand', '13', 'jaarlijks, december · niet bevestigd'],
  ]);
  // W3: established = confirmed || seen >= 2 — only 13e maand (confirmed:0, seen:1) is muted.
  expect(m.sources.map((s) => s.amountMuted)).toEqual([false, false, true]);
  expect(m.seen.map((s) => s.date)).toEqual(['2026-08-24', '2026-07-24', '2026-06-24', '2026-05-24']);
  // R3 fix #2.
  const en = buildIncome({ now: DEMO_NOW, lang: 'en', payday: v.payday, incomeSources: v.incomeSources, incomeSeen: v.incomeSeen });
  expect(en.sources.map((s) => s.meta)).toEqual(['monthly, 24th', 'yearly, May', 'yearly, December · not confirmed']);
  // task-5-fix3.md item 1.
  const ar = buildIncome({ now: DEMO_NOW, lang: 'ar', payday: v.payday, incomeSources: v.incomeSources, incomeSeen: v.incomeSeen });
  expect(ar.sources.map((s) => s.meta)).toEqual(['شهريًا، يوم ٢٤', 'سنويًا، مايو', 'سنويًا، ديسمبر · غير مؤكد']);
});
test('liabilities and purchases, in the prototype order (prototype/parts/4b-extra-screens.html Screen/PlanLiabilities)', () => {
  const v = fixtureViews(fixture);
  const m = buildLiabilities({ now: DEMO_NOW, lang: 'nl', demo: true, liabilities: v.liabilities, purchases: v.liabilityPurchases });
  expect(m.meta).toBe('€ 412 bij 1 aanbieder · volgende termijn 5 okt');
  expect(m.liabilities[0].sourcesLabel).toBe('bank ✓ · e-mail ✓ · PSD2 –');
  expect(m.liabilities[0].initials).toBe('KL');
  expect(m.purchases.map((p) => [p.name, p.initials, p.categoryKey, p.note, p.chip, p.route])).toEqual([
    ['bol.com', 'BC', 'kleding', '3 × € 34,33 · volgende 5 okt', 'e-mail', '/purchases/demo-bol-103'],
    ['Zalando', 'ZA', 'overig', 'Betaal later · vervalt 28 sep', 'e-mail', null],
    ['Klarna (aankoop onbekend)', 'KL', 'openstaand', 'gezien op bank 5 aug · wijs een winkel toe', 'unknown', null],
  ]);
  // R3 fix #2.
  const en = buildLiabilities({ now: DEMO_NOW, lang: 'en', demo: true, liabilities: v.liabilities, purchases: v.liabilityPurchases });
  expect(en.meta).toBe('€412 at 1 provider · next instalment 5 Oct');
  expect(en.purchases.map((p) => p.note)).toEqual(['3 × €34.33 · next 5 Oct', 'Pay later · due 28 Sep', 'seen on bank 5 Aug · assign a shop']);
  // task-5-fix3.md item 1.
  const ar = buildLiabilities({ now: DEMO_NOW, lang: 'ar', demo: true, liabilities: v.liabilities, purchases: v.liabilityPurchases });
  expect(ar.meta).toBe(arText('⁦٤١٢ يورو⁩ لدى مزوّد واحد · القسط التالي ٥ أكتوبر'));
  expect(ar.purchases.map((p) => p.note)).toEqual([arText('٣ × ⁦٣٤٫٣٣ يورو⁩ · التالي ٥ أكتوبر'), 'ادفع لاحقًا · يستحق ٢٨ سبتمبر', 'شوهد في البنك ٥ أغسطس · عيّن متجرًا']);
});
test('contracts, in the prototype order (prototype/parts/4b-extra-screens.html Screen/PlanContracts)', () => {
  const v = fixtureViews(fixture);
  const m = buildContracts({ now: DEMO_NOW, lang: 'nl', demo: true, contracts: v.contracts, alerts: v.alerts });
  expect(m.meta).toBe('5 contracten · 1 loopt binnenkort af');
  expect(m.contracts.map((c) => [c.label, c.kind, c.kindLabel, c.endingChip, c.meta])).toEqual([
    ['Energie · Eneco', 'energie', 'Energie', 'loopt af 1 mrt', '€ 145 per maand · opzegtermijn 30 dagen'],
    ['Zorgverzekering · CZ', 'zorg', 'Zorg', null, '€ 142 per maand · overstappen 12 nov – 31 dec'],
    ['Mobiel · Odido', 'telefoon', 'Telefoon', null, '€ 27 per maand · loopt af 15 jan, opzegtermijn 30 dagen'],
    ['Internet · Ziggo', 'internet', 'Internet', null, '€ 52 per maand · maandelijks opzegbaar'],
    ['Autoverzekering · ANWB', 'verzekering', 'Verzekering', null, '€ 68 per maand · loopt af 1 jun'],
  ]);
  // R3 fix #2. "Mobiel · Odido" / kind "telefoon" translates to "Phone" (task-5-fix1.md's report wrongly
  // called this a "Phone (en)" test that already existed — task-5-fix2.md fix #2 — this is the real one.
  const en = buildContracts({ now: DEMO_NOW, lang: 'en', demo: true, contracts: v.contracts, alerts: v.alerts });
  expect(en.contracts.map((c) => [c.label, c.kindLabel])).toEqual([
    ['Energy · Eneco', 'Energy'],
    ['Health insurance · CZ', 'Health'],
    ['Mobile · Odido', 'Phone'],
    ['Internet · Ziggo', 'Internet'],
    ['Car insurance · ANWB', 'Insurance'],
  ]);
  // task-5-fix3.md item 1.
  const ar = buildContracts({ now: DEMO_NOW, lang: 'ar', demo: true, contracts: v.contracts, alerts: v.alerts });
  expect(ar.contracts.map((c) => [c.label, c.kindLabel])).toEqual([
    ['الطاقة · Eneco', 'الطاقة'],
    ['التأمين الصحي · CZ', 'الصحة'],
    ['الجوال · Odido', 'الهاتف'],
    ['الإنترنت · Ziggo', 'الإنترنت'],
    ['تأمين السيارة · ANWB', 'التأمين'],
  ]);
});
test('wishlist items and status, in the prototype order (prototype/parts/3-scan-plan.html Screen/PlanWishlist)', () => {
  const v = fixtureViews(fixture);
  const m = buildWishlist({ now: DEMO_NOW, lang: 'nl', wishlist: v.wishlist });
  expect(m.meta).toBe('€ 329 geparkeerd');
  expect(m.items.map((i) => [i.label, i.status.text, i.status.tone])).toEqual([
    ['Sneakers', 'beslis nu', 'tight'],
    ['Koptelefoon', 'beslis over 14 dagen', 'ink-2'],
  ]);
  // R3 fix #2.
  const en = buildWishlist({ now: DEMO_NOW, lang: 'en', wishlist: v.wishlist });
  expect(en.items.map((i) => [i.label, i.status.text])).toEqual([
    ['Sneakers', 'decide now'],
    ['Headphones', 'decide in 14 days'],
  ]);
  // task-5-fix3.md item 1.
  const ar = buildWishlist({ now: DEMO_NOW, lang: 'ar', wishlist: v.wishlist });
  expect(ar.items.map((i) => [i.label, i.status.text])).toEqual([
    ['حذاء رياضي', 'قرّر الآن'],
    ['سماعات رأس', 'قرّر بعد ١٤ يومًا'],
  ]);
});
test('confirm queue filters and rows, in the prototype CANDIDATES order', () => {
  const v = fixtureViews(fixture);
  const m = buildConfirmQueue({ candidates: v.candidates, senders: v.senders, now: DEMO_NOW, lang: 'nl', demo: true, filterCounts: v.counts });
  expect(m.filters).toEqual([{ key: 'fixed', label: 'Vaste lasten', n: 12 }, { key: 'income', label: 'Inkomen', n: 2 }]);
  expect(m.confirmAllLabel).toBe('Bevestig alles met hoge zekerheid (9)');
  expect(m.rows.map((r) => [r.name, r.cadenceLabel])).toEqual([
    ['Disney+', 'maandelijks'],
    ['Odido', 'maandelijks'],
    ['Gemeente Veghel', 'per kwartaal'],
    ['Sportschool BasicFit', 'maandelijks'],
    ['Waterschap', 'jaarlijks'],
  ]);
  // task-5-fix3.md item 1: seenLabel in EN and AR.
  expect(m.rows.map((r) => r.seenLabel)).toEqual([
    'gezien 3×, laatste 11 sep',
    'gezien 7×, laatste 15 aug',
    'gezien 2×, laatste 1 jul',
    'gezien 6×, laatste 1 sep',
    'gezien 1×, laatste 12 mrt',
  ]);
  expect(m.empty).toBe(false);
  // Task 6: PlanConfirm's `?filter=mail` senders, in fixture order.
  expect(m.senders.map((s) => [s.name, s.avatarKey, s.initials, s.ordersRead])).toEqual([
    ['bol.com', 'kleding', 'BC', 6],
    ['Thuisbezorgd', 'uiteten', 'TB', 3],
  ]);
  // R3 fix #2 — R7 fix #4's lowercase ids (maandelijks-2/jaarlijks-2/per-kwartaal-2).
  const en = buildConfirmQueue({ candidates: v.candidates, senders: v.senders, now: DEMO_NOW, lang: 'en', demo: true, filterCounts: v.counts });
  expect(en.filters).toEqual([{ key: 'fixed', label: 'Fixed costs', n: 12 }, { key: 'income', label: 'Income', n: 2 }]);
  expect(en.rows.map((r) => r.cadenceLabel)).toEqual(['monthly', 'monthly', 'quarterly', 'monthly', 'yearly']);
  expect(en.rows.map((r) => r.seenLabel)).toEqual([
    'seen 3×, last 11 Sep',
    'seen 7×, last 15 Aug',
    'seen 2×, last 1 Jul',
    'seen 6×, last 1 Sep',
    'seen 1×, last 12 Mar',
  ]);
  // task-5-fix3.md item 1.
  const ar = buildConfirmQueue({ candidates: v.candidates, senders: v.senders, now: DEMO_NOW, lang: 'ar', demo: true, filterCounts: v.counts });
  expect(ar.filters).toEqual([{ key: 'fixed', label: 'التكاليف الثابتة', n: 12 }, { key: 'income', label: 'الدخل', n: 2 }]);
  expect(ar.confirmAllLabel).toBe('تأكيد كل ما هو عالي الثقة (٩)');
  expect(ar.rows.map((r) => r.cadenceLabel)).toEqual(['شهريًا', 'شهريًا', 'كل ربع سنة', 'شهريًا', 'سنويًا']);
  expect(ar.rows.map((r) => r.seenLabel)).toEqual([
    'شوهد ٣×، آخر مرة ١١ سبتمبر',
    'شوهد ٧×، آخر مرة ١٥ أغسطس',
    'شوهد ٢×، آخر مرة ١ يوليو',
    'شوهد ٦×، آخر مرة ١ سبتمبر',
    'شوهد ١×، آخر مرة ١٢ مارس',
  ]);
});
// task-5-fix2.md ruling W4 + task-5-fix3.md item 4: outside demo, listCandidates is [] (no real
// candidate-detection table yet), so the filter badges must also read 0 — never borrow getHubCounts'
// "unconfirmed commitments/income" numbers, which count a different thing — and confirmAllLabel is empty
// (no real high-confidence count to show).
test('confirm queue is empty outside demo mode, and its counts/confirmAllLabel don\'t promise rows it doesn\'t have', () => {
  const m = buildConfirmQueue({ candidates: [], senders: [], now: DEMO_NOW, lang: 'nl', demo: false, filterCounts: { fixed: 0, income: 0 } });
  expect(m.empty).toBe(true);
  expect(m.rows).toEqual([]);
  expect(m.senders).toEqual([]);
  expect(m.filters.map((f) => f.n)).toEqual([0, 0]);
  expect(m.confirmAllLabel).toBe('');
});
test('what-if sliders/toggles default to the prototype reference figures', () => {
  const base = { incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, fixedBudgetsCents: 27000, days: 31, gymCents: 2900, netflixCents: 1200 };
  const m = buildWhatIf({ now: DEMO_NOW, lang: 'nl', base });
  expect(m.sliders.map((s) => s.valueCents)).toEqual([9000, 15000, 6000, 25000]);
  expect(m.toggles).toEqual([
    { key: 'gym', label: 'Zonder sportschool', sub: '€ 29 per maand', cents: 2900, off: false },
    { key: 'netflix', label: 'Zonder Netflix', sub: '€ 12 per maand', cents: 1200, off: false },
  ]);
  // R3 fix #2.
  const en = buildWhatIf({ now: DEMO_NOW, lang: 'en', base });
  expect(en.toggles.map((t) => t.label)).toEqual(['Without gym', 'Without Netflix']);
  expect(en.sliders.map((s) => s.label)).toEqual(['Eating out', 'Clothing', 'Delivery', 'Buffer per month']);
  // task-5-fix3.md item 1.
  const ar = buildWhatIf({ now: DEMO_NOW, lang: 'ar', base });
  expect(ar.toggles.map((t) => t.label)).toEqual(['بدون النادي الرياضي', 'بدون Netflix']);
  expect(ar.sliders.map((s) => s.label)).toEqual(['الأكل خارج المنزل', 'الملابس', 'التوصيل', 'الاحتياطي شهريًا']);
});
test('proposal cuts uiteten/bezorgd/kleding, keeps the rest, in the prototype budget order', () => {
  const v = fixtureViews(fixture);
  const overrides = { discretionaryKeys: new Set(['uiteten', 'bezorgd', 'koffie', 'kleding']), proposedCents: { uiteten: 7000, bezorgd: 4000, kleding: 10000 } };
  const m = buildProposal({ now: DEMO_NOW, lang: 'nl', demo: true, budgets: v.budgets, overrides });
  expect(m.rows.map((r) => r.key)).toEqual(['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig']);
  expect(m.rows.map((r) => r.delta.text)).toEqual(['—', '− € 20', '− € 20', '—', '—', '− € 50', '—']);
  expect(m.totalCurrent).toBe('€ 1.020');
  expect(m.totalProposed).toBe('€ 930');
  expect(m.totalDelta).toBe('− € 90');
  // R3 fix #2.
  const en = buildProposal({ now: DEMO_NOW, lang: 'en', demo: true, budgets: v.budgets, overrides });
  expect(en.rows.map((r) => r.label)).toEqual(['Groceries', 'Eating out', 'Delivery', 'Coffee & snacks', 'Transport', 'Clothing', 'Other']);
  // task-5-fix3.md item 1.
  const ar = buildProposal({ now: DEMO_NOW, lang: 'ar', demo: true, budgets: v.budgets, overrides });
  expect(ar.rows.map((r) => r.label)).toEqual(['البقالة', 'الأكل خارج المنزل', 'التوصيل', 'القهوة والوجبات الخفيفة', 'المواصلات', 'الملابس', 'أخرى']);
});

// Phase 6c Task 7: real liabilities read their next instalment from the purchases' tables and say whether the
// e-mail path is on.
test('real liabilities: next instalment from the schedule, sources line from the paths', () => {
  const row = { id: 1, label: 'Klarna', initials: null, openingBalanceCents: 10300, currentBalanceCents: 6866, instalmentCents: 3434, dueDay: null, provider: 'klarna', needsBalance: false, lastPayment: { cents: 3434, date: '2026-09-05' } };
  const withMail = buildLiabilities({ now: DEMO_NOW, lang: 'nl', demo: false, liabilities: [{ ...row, nextDue: { date: '2026-10-05', cents: 3433 }, paths: { bank: true, mail: true } }], purchases: [] });
  expect(withMail.liabilities[0].sourcesLabel).toBe('bank ✓ · e-mail ✓');
  expect(withMail.liabilities[0].next).toEqual({ cents: 3433, date: '5 okt' });
  expect(withMail.meta).toBe('€ 69 bij 1 aanbieder · volgende termijn 5 okt');
  const en = buildLiabilities({ now: DEMO_NOW, lang: 'en', demo: false, liabilities: [{ ...row, nextDue: null, paths: { bank: true, mail: false } }], purchases: [] });
  expect(en.liabilities[0].sourcesLabel).toBe('bank ✓ · e-mail –');
  expect(en.liabilities[0].next).toBeNull();
});

// U3: a 4-weekly income reads "Every 4 weeks" and the hub's monthly figure is amount x 13 / 12.
test('a 4-weekly primary income shows its cadence and a 13/12 monthly figure', () => {
  const src = { id: 9, label: 'Werk', amountCents: 240000, cadence: 'fourweekly' as const, anchorDate: '2026-09-10', dayOfMonth: 10, month: null, isPrimary: true, confirmed: true, detectedSeen: null, initials: null };
  const m = buildIncome({ now: DEMO_NOW, lang: 'en', payday: 10, incomeSources: [src], incomeSeen: [] });
  expect(m.sources[0].meta).toBe('Every 4 weeks');
  expect(m.meta).toContain('€2,600'); // 2.400 x 13 / 12
});

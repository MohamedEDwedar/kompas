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

test('plan hub rows carry the prototype values', () => {
  const m = buildPlanHub({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.counts).toEqual({ fixed: 12, income: 2, senders: 2 });
  expect(m.rows.map((r) => r.value)).toEqual(['€ 3.300 op de 24e', '€ 1.830 per maand, 14 posten', '€ 165 per maand opzij', 'Buffer 32 %', '€ 1.120 per periode', '€ 329 geparkeerd', '€ 412', 'Energie loopt af 1 mrt']);
  expect(m.preview).toHaveLength(3);
});
test('fixed costs grouped by category with paid/expected labels', () => {
  const m = buildFixed({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.summary).toBe('€ 1.830 per maand · deze periode betaald € 680, nog € 1.150');
  expect(m.groups.map((g) => g.title)).toEqual(['Wonen', 'Verzekeringen', 'Abonnementen']);
  expect(m.groups[0].rows[0].status).toEqual({ text: 'verwacht 24 sep', tone: 'ink-2' });
  expect(m.groups[0].rows[2].status).toEqual({ text: '2 periodes niet gezien', tone: 'tight' });
});
test('budgets table rows', () => {
  const m = buildBudgets({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.total).toBe('€ 1.120 per periode · 24 aug – 23 sep');
  expect(m.rows[0]).toEqual(expect.objectContaining({ label: 'Boodschappen', nibud: '€ 420', median: '€ 540', limit: '€ 480' }));
  expect(m.rows[2].nibud).toBe('—');
});
test('provisions month strip and rows (prototype/parts/3-scan-plan.html:141,146-149)', () => {
  const v = fixtureViews(fixture);
  const m = buildProvisions({ now: DEMO_NOW, lang: 'nl', provisionsCents: v.provisionsCents, provisions: v.provisions, calendarEvents: v.calendarEvents });
  expect(m.meta).toBe('€ 165 per maand opzij');
  expect(m.months.filter((mo) => mo.on).map((mo) => mo.label)).toEqual(['jan', 'mrt', 'apr', 'mei', 'jul', 'nov', 'dec']);
  expect(m.rows.map((r) => r.label)).toEqual(['Vakantie', 'Eigen risico', 'APK & onderhoud', 'Vakantiegeld']);
  expect(m.rows.map((r) => r.meta)).toEqual(['juli · € 1.200 per jaar', 'januari · € 385 per jaar', 'april · € 400 per jaar', 'mei · inkomen']);
  expect(m.rows.map((r) => r.amountText)).toEqual(['€ 100 /mnd', '€ 32 /mnd', '€ 33 /mnd', '+ € 1.960']);
  expect(m.rows.map((r) => r.coveredLabel)).toEqual(['gedekt', 'gedekt', 'niet gedekt', null]);
});
test('fixed cost detail (Huur, prototype/parts/4b-extra-screens.html:191-198)', () => {
  const v = fixtureViews(fixture);
  const m = buildFixedDetail({ now: DEMO_NOW, lang: 'nl', commitments: v.commitments, series: demoAnalytics.fixedSeries }, 1);
  expect(m).toEqual(expect.objectContaining({
    label: 'Huur',
    provider: 'Woningstichting',
    meta: 'Woningstichting · maandelijks, 24e',
    amountCents: 115000,
    status: { text: 'verwacht 24 sep', tone: 'fine' },
    categoryLabel: 'Wonen',
    seriesCaption: '12 maanden · € 1.100 → € 1.150 sinds juli (+ 4,5 %)',
  }));
});
test('goals: buffer split and after-buffer note (prototype/parts/3-scan-plan.html:160,166)', () => {
  const v = fixtureViews(fixture);
  const m = buildGoals({ now: DEMO_NOW, lang: 'nl', goals: v.goals });
  expect(m.buffer).toEqual({ label: 'Buffer', valueText: '€ 960', pct: 32, meta: 'van € 3.000 · 32 %', note: '€ 250 per maand · op koers' });
  expect(m.afterBuffer).toEqual([{ id: 2, label: 'Nieuwe laptop', sub: '€ 1.400 · na buffer', valueCents: 0 }]);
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
  expect(m.sources.map((s) => s.amountMuted)).toEqual([false, true, true]);
  expect(m.seen.map((s) => s.date)).toEqual(['2026-08-24', '2026-07-24', '2026-06-24', '2026-05-24']);
});
test('liabilities and purchases, in the prototype order (prototype/parts/4b-extra-screens.html Screen/PlanLiabilities)', () => {
  const v = fixtureViews(fixture);
  const m = buildLiabilities({ now: DEMO_NOW, lang: 'nl', liabilities: v.liabilities, purchases: v.liabilityPurchases });
  expect(m.meta).toBe('€ 412 bij 1 aanbieder · volgende termijn 5 okt');
  expect(m.liabilities[0].sourcesLabel).toBe('bank ✓ · e-mail ✓ · PSD2 –');
  expect(m.purchases.map((p) => [p.name, p.initials, p.categoryKey, p.note, p.chip, p.route])).toEqual([
    ['bol.com', 'BC', 'kleding', '3 × € 34,33 · volgende 5 okt', 'e-mail', '/purchases/demo-bol-103'],
    ['Zalando', 'ZA', 'overig', 'Betaal later · vervalt 28 sep', 'e-mail', null],
    ['Klarna (aankoop onbekend)', 'KL', 'openstaand', 'gezien op bank 5 aug · wijs een winkel toe', 'unknown', null],
  ]);
});
test('contracts, in the prototype order (prototype/parts/4b-extra-screens.html Screen/PlanContracts)', () => {
  const v = fixtureViews(fixture);
  const m = buildContracts({ now: DEMO_NOW, lang: 'nl', contracts: v.contracts, alerts: v.alerts });
  expect(m.meta).toBe('5 contracten · 1 loopt binnenkort af');
  expect(m.contracts.map((c) => [c.label, c.kind, c.kindLabel, c.endingChip, c.meta])).toEqual([
    ['Energie · Eneco', 'energie', 'Energie', 'loopt af 1 mrt', '€ 145 per maand · opzegtermijn 30 dagen'],
    ['Zorgverzekering · CZ', 'zorg', 'Zorg', null, '€ 142 per maand · overstappen 12 nov – 31 dec'],
    ['Mobiel · Odido', 'telefoon', 'Telefoon', null, '€ 27 per maand · loopt af 15 jan, opzegtermijn 30 dagen'],
    ['Internet · Ziggo', 'internet', 'Internet', null, '€ 52 per maand · maandelijks opzegbaar'],
    ['Autoverzekering · ANWB', 'verzekering', 'Verzekering', null, '€ 68 per maand · loopt af 1 jun'],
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
});
test('confirm queue title, filters and rows', () => {
  const v = fixtureViews(fixture);
  const m = buildConfirmQueue({ candidates: v.candidates, now: DEMO_NOW, lang: 'nl', filterCounts: v.counts });
  expect(m.title).toBe('Te bevestigen');
  expect(m.filters).toEqual([{ key: 'fixed', label: 'Vaste lasten', n: 12 }, { key: 'income', label: 'Inkomen', n: 2 }]);
  expect(m.confirmAllLabel).toBe('Bevestig alles met hoge zekerheid (9)');
  expect(m.rows).toHaveLength(5);
  expect(m.empty).toBe(false);
});
test('what-if sliders/toggles default to the prototype reference figures', () => {
  const m = buildWhatIf({ now: DEMO_NOW, lang: 'nl', base: { incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, fixedBudgetsCents: 27000, days: 31, gymCents: 2900, netflixCents: 1200 } });
  expect(m.sliders.map((s) => s.valueCents)).toEqual([9000, 15000, 6000, 25000]);
  expect(m.toggles).toEqual([
    { key: 'gym', label: 'Zonder sportschool', cents: 2900, off: false },
    { key: 'netflix', label: 'Zonder Netflix', cents: 1200, off: false },
  ]);
});
test('proposal cuts uiteten/bezorgd/kleding, keeps the rest, in the prototype budget order', () => {
  const v = fixtureViews(fixture);
  const m = buildProposal({
    now: DEMO_NOW,
    lang: 'nl',
    budgets: v.budgets,
    overrides: { discretionaryKeys: new Set(['uiteten', 'bezorgd', 'koffie', 'kleding']), proposedCents: { uiteten: 7000, bezorgd: 4000, kleding: 10000 } },
  });
  expect(m.rows.map((r) => r.key)).toEqual(['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig']);
  expect(m.rows.map((r) => r.delta.text)).toEqual(['—', '− € 20', '− € 20', '—', '—', '− € 50', '—']);
  expect(m.totalCurrent).toBe('€ 1.020');
  expect(m.totalProposed).toBe('€ 930');
  expect(m.totalDelta).toBe('− € 90');
});

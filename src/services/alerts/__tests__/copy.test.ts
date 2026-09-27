import { alertCopy } from '../copy';
const P: Record<string, Record<string, string | number | boolean | null>> = {
  daily_allowance: { perDayEuros: 23, daysLeft: 11, fixedCovered: true },
  commitment_due: { label: 'Huur', amountCents: 115000, dueDate: '2026-09-17', balanceAfterCents: 134000 },
  commitment_risk: { label: 'Huur', dueDate: '2026-09-17', shortCents: 21000 },
  payday_save: { saveCents: 25000, goal: 'Buffer' },
  savings_not_moved: { saveCents: 25000, goal: 'Buffer', since: '2026-08-24' },
  income_missing: { expectedCents: 330000, expectedDay: 24 },
  pace_warn: { label: 'Kleding', spentCents: 12000, limitCents: 15000 },
  over_budget: { label: 'Uit eten', spentCents: 9600, limitCents: 9000 },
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
  receipt_needs_review: { merchant: 'Lidl', totalCents: 3418, reason: 'review' },
  receipt_source_failing: { source: 'Lidl Plus' },
  cycle_summary: { start: '2026-07-24', end: '2026-08-23', incomeCents: 245000, spentCents: 230000, savedCents: 15000 },
  stale_data: { days: 4 },
};
test('§10 designs in Dutch and English', () => {
  expect(alertCopy('daily_allowance', { perDayEuros: 23, daysLeft: 11, fixedCovered: true }, 'nl')).toEqual({ title: '€ 23 vandaag', body: 'Nog 11 dagen tot salaris. Vaste lasten zijn gedekt.', action: null });
  expect(alertCopy('daily_allowance', { perDayEuros: 23, daysLeft: 11, fixedCovered: true }, 'en').body).toBe('11 days to payday. Fixed costs are covered.');
  expect(alertCopy('contract_expiring', { label: 'Energie · Eneco', kind: 'energie', endDate: '2027-03-01', deadline: '2027-01-30' }, 'nl')).toEqual({ title: 'Energiecontract loopt af op 1 mrt', body: 'Opzegtermijn tot 30 jan. Vergelijk aanbieders.', action: null });
  expect(alertCopy('bank_session_expiring', { provider: 'abnamro', days: 3, expired: false }, 'nl')).toEqual({ title: 'Bankkoppeling verloopt over 3 dagen', body: 'Vernieuw je toestemming in Instellingen.', action: 'Vernieuwen' });
  expect(alertCopy('commitment_due', P.commitment_due, 'nl').title).toBe('Huur € 1.150 op donderdag');
  expect(alertCopy('commitment_risk', P.commitment_risk, 'nl')).toEqual({ title: 'Huur komt in de knel', body: 'Op donderdag kom je € 210 tekort. Open Kompas voor opties.', action: 'Open' });
  expect(alertCopy('payday_save', P.payday_save, 'nl')).toEqual({ title: 'Salaris verwacht vandaag', body: 'Zet € 250 apart voor Buffer.', action: 'Open ABN AMRO' });
  expect(alertCopy('wish_decide', P.wish_decide, 'nl')).toEqual({ title: 'Sneakers € 80 — beslis nu', body: 'Past nu binnen je dagbudget (€ 23).', action: 'Beslissen' });
  expect(alertCopy('weekly_review', P.weekly_review, 'nl').body).toBe('2 minuten. 4 transacties om in te delen.');
  expect(alertCopy('stale_data', { days: 3 }, 'nl').title).toBe('Kompas is 3 dagen niet bijgewerkt');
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

import { buildContracts } from '../useContracts';
import type { ContractRow } from '@/data/repos/contracts';
import { arText } from '@/test-utils/arabic';

// Phase 6a Task 10 (F24): real contracts compose the prototype's row copy (4b-extra-screens.html
// Screen/PlanContracts) from their own dates instead of the demo's stored notes.
const NOW = new Date('2026-09-27T12:00:00+02:00');
const row = (o: Partial<ContractRow> & Pick<ContractRow, 'id' | 'kind' | 'provider'>): ContractRow => ({ label: `x · ${o.provider}`, amountCents: null, endDate: null, noticeDays: 30, notes: null, commitmentId: null, ...o });
const rows = [
  row({ id: 1, kind: 'energie', provider: 'Vattenfall', amountCents: 14500, endDate: '2026-12-15' }), // deadline 15 Nov: 49 days → expiring
  row({ id: 2, kind: 'zorg', provider: 'CZ', amountCents: 14200 }),
  row({ id: 3, kind: 'telefoon', provider: 'Odido', amountCents: 2700, endDate: '2027-01-15' }),
  row({ id: 4, kind: 'internet', provider: 'Ziggo', amountCents: 5200 }),
  row({ id: 5, kind: 'verzekering', provider: 'ANWB', amountCents: 6800, endDate: '2027-06-01', noticeDays: 0 }),
  row({ id: 6, kind: 'anders', provider: 'Basic-Fit', endDate: '2027-03-01', noticeDays: 7 }),
];

test('real contracts: label from kind and provider, a chip only when the notice deadline is near, meta from the dates', () => {
  const m = buildContracts({ now: NOW, lang: 'nl', demo: false, contracts: rows, alerts: [] });
  expect(m.meta).toBe('6 contracten · 1 loopt binnenkort af');
  expect(m.contracts.map((c) => [c.label, c.endingChip, c.meta])).toEqual([
    ['Energie · Vattenfall', 'loopt af 15 dec', '€ 145 per maand · opzegtermijn 30 dagen'],
    ['Zorg · CZ', null, '€ 142 per maand · overstappen 12 nov – 31 dec'],
    ['Telefoon · Odido', null, '€ 27 per maand · loopt af 15 jan, opzegtermijn 30 dagen'],
    ['Internet · Ziggo', null, '€ 52 per maand · maandelijks opzegbaar'],
    ['Verzekering · ANWB', null, '€ 68 per maand · loopt af 1 jun'],
    ['Anders · Basic-Fit', null, 'loopt af 1 mrt, opzegtermijn 7 dagen'],
  ]);
});

test('the composed copy reads in English and Arabic', () => {
  const en = buildContracts({ now: NOW, lang: 'en', demo: false, contracts: rows, alerts: [] });
  expect(en.contracts.map((c) => [c.label, c.endingChip, c.meta])).toEqual([
    ['Energy · Vattenfall', 'ends 15 Dec', '€145 per month · 30 days notice'],
    ['Health · CZ', null, '€142 per month · switch 12 Nov – 31 Dec'],
    ['Phone · Odido', null, '€27 per month · ends 15 Jan, 30 days notice'],
    ['Internet · Ziggo', null, '€52 per month · cancel monthly'],
    ['Insurance · ANWB', null, '€68 per month · ends 1 Jun'],
    [expect.stringMatching(/ · Basic-Fit$/), null, 'ends 1 Mar, 7 days notice'],
  ]);
  const ar = buildContracts({ now: NOW, lang: 'ar', demo: false, contracts: rows, alerts: [] });
  expect(ar.contracts.map((c) => [c.endingChip, c.meta])).toEqual([
    ['ينتهي ١٥ ديسمبر', arText('⁦١٤٥ يورو⁩ شهريًا · مهلة إلغاء ٣٠ يومًا')],
    [null, arText('⁦١٤٢ يورو⁩ شهريًا · التبديل ١٢ نوفمبر – ٣١ ديسمبر')],
    [null, arText('⁦٢٧ يورو⁩ شهريًا · ينتهي ١٥ يناير، مهلة إلغاء ٣٠ يومًا')],
    [null, arText('⁦٥٢ يورو⁩ شهريًا · قابل للإلغاء شهريًا')],
    [null, arText('⁦٦٨ يورو⁩ شهريًا · ينتهي ١ يونيو')],
    [null, 'ينتهي ١ مارس، مهلة إلغاء ٧ أيام'],
  ]);
});

test('Q9: a contract whose end date has passed reads as ended in all three languages, with no chip', () => {
  const old = [row({ id: 7, kind: 'telefoon', provider: 'Odido', amountCents: 2700, endDate: '2026-08-15' })];
  const line = (lang: 'en' | 'nl' | 'ar') => buildContracts({ now: NOW, lang, demo: false, contracts: old, alerts: [] }).contracts[0];
  expect(line('en')).toMatchObject({ endingChip: null, meta: '€27 per month · ended 15 Aug' });
  expect(line('nl').meta).toBe('€ 27 per maand · liep af 15 aug');
  expect(line('ar').meta).toContain('انتهى');
});

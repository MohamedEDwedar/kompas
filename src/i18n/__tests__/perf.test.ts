// Review M2 (AGENTS.md §7): formatting and translating a list is cheap. 1 000 transaction rows — a year of days, merchants,
// raw bank lines, Dutch category labels — mapped for the list (mapTxRow: name, category, day label) and their amounts
// formatted, in English, Dutch and Arabic, stay under 50 ms each in jest. Each language starts cold: a language switch
// clears the translation memo.
import { mapTxRow } from '@/hooks/useTransactions';
import type { TxRowRaw } from '@/data/repos/transactions';
import { formatCents } from '@/lib/money';
import { useSession, type Lang } from '@/state/session';
import { addDays } from '@/lib/dateMath';

const MERCHANTS = ['Albert Heijn', 'Jumbo', 'Lidl', 'Huur · Woningstichting', 'Energie · Vattenfall', 'Action', 'bol.com', 'Thuisbezorgd', 'NS', 'Disney+', 'Kruidvat', 'HEMA'];
const CATEGORIES = ['Boodschappen', 'Uit eten', 'Vervoer', 'Kleding', 'Wonen', 'Abonnementen', 'Overig', null];
const rows: TxRowRaw[] = Array.from({ length: 1000 }, (_, i) => {
  const bank = i % 7 === 0;
  const name = bank ? `SEPA Overboeking IBAN: NL${10 + (i % 80)}ABNA04171643${String(i).padStart(2, '0')} Naam: J. de Vries Omschrijving: ${i}` : `${MERCHANTS[i % MERCHANTS.length]}${i % 3 === 0 ? ` ${i}` : ''}`;
  return {
    id: i, bookingDate: addDays('2026-09-27', -(i % 365)), amountCents: (i % 5 === 0 ? 1 : -1) * (100 + i * 37), displayName: name, descriptionRaw: name,
    merchantKey: `m${i % 90}`, categoryId: i % 8, categoryKey: 'boodschappen', categoryLabel: CATEGORIES[i % CATEGORIES.length], categoryKind: null,
    commitmentId: null, commitmentLabel: null, receiptId: null, needsReview: false, refunded: false, externalRef: null, source: 'camt', accountId: 1, accountShort: 'ABN', incomeSourceId: null,
  };
});
const now = new Date('2026-09-27T10:00:00Z');

function run(lang: Lang): number {
  useSession.setState({ lang: lang === 'en' ? 'nl' : 'en' });
  useSession.setState({ lang }); // a language switch: the memo starts cold
  const t0 = performance.now();
  for (const r of rows) {
    const m = mapTxRow(r, now, lang);
    formatCents(m.amountCents, { lang, sign: 'auto' });
  }
  return performance.now() - t0;
}

test.each(['en', 'nl', 'ar'] as const)('1 000 rows mapped and formatted in %s under 50 ms', (lang) => {
  run(lang); // warm the JIT, not the memo (run() switches language first)
  const ms = Math.min(run(lang), run(lang));
  // eslint-disable-next-line no-console
  console.log(`perf ${lang}: ${ms.toFixed(1)} ms for 1 000 rows`);
  expect(ms).toBeLessThan(50);
});

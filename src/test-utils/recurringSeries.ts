import type { TxLite } from '@/engine/recurring';

// Synthetic series from phone spec §18 for the recurring detector.
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export const monthly = (key: string, cents: number, day: number, months = 6, y = 2026, mEnd = 9): TxLite[] =>
  Array.from({ length: months }, (_, i) => {
    const m = mEnd - i;
    const yy = m <= 0 ? y - 1 : y;
    return { merchantKey: key, displayName: key, bookingDate: iso(yy, ((m + 11) % 12) + 1, day), amountCents: -cents, categoryId: null };
  });
export const steppedEnergy = (): TxLite[] => [...monthly('eneco', 14500, 1, 3), ...monthly('eneco', 12000, 1, 4, 2026, 6)];
export const skippedMonth = (): TxLite[] => monthly('ziggo', 5200, 10, 6).filter((t) => !t.bookingDate.startsWith('2026-07'));
export const quarterly = (): TxLite[] =>
  [iso(2026, 9, 1), iso(2026, 6, 1), iso(2026, 3, 1), iso(2025, 12, 1)].map((d) => ({ merchantKey: 'gemeente veghel', displayName: 'Gemeente Veghel', bookingDate: d, amountCents: -9500, categoryId: null }));
export const yearly = (): TxLite[] =>
  [iso(2026, 3, 12), iso(2025, 3, 14), iso(2024, 3, 11)].map((d) => ({ merchantKey: 'waterschap', displayName: 'Waterschap', bookingDate: d, amountCents: -21200, categoryId: null }));
export const salary = (): TxLite[] => monthly('werkgever b.v.', 245000, 24, 6).map((t) => ({ ...t, amountCents: -t.amountCents }));
export const vakantiegeld = (): TxLite => ({ merchantKey: 'werkgever b.v.', displayName: 'Werkgever B.V.', bookingDate: iso(2026, 5, 24), amountCents: 196000, categoryId: null });
export const mayCredits = (): TxLite[] =>
  [iso(2026, 5, 22), iso(2025, 5, 23), iso(2024, 5, 24)].map((d) => ({ merchantKey: 'vakantiegeld werkgever', displayName: 'Werkgever B.V.', bookingDate: d, amountCents: 196000, categoryId: null }));
export const noise = (): TxLite[] =>
  [3, 11, 19, 27, 4, 15].map((d, i) => ({ merchantKey: 'albert heijn', displayName: 'Albert Heijn', bookingDate: iso(2026, 9 - (i % 3), d), amountCents: -(1000 + i * 1337) % 9000, categoryId: 1 }));

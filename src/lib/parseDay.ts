// Small numbers typed in a text field (a day of the month, a notice period in days, a date's figures) in any digits
// (English first, Task 5 follow-up): Arabic-Indic "١٥" and Persian "۱۵" read as 15, as Latin does. One helper for every
// such field (IncomeEdit, CandidateEdit, LiabilityEdit, ContractEdit); amounts have their own parser (parseAmount.ts).
// Pure: no app imports.

/** Arabic-Indic (٠–٩) and Persian (۰–۹) digits → Latin; everything else unchanged. */
export function latinDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
}

/** "25", "de 25e", "the 25th", "اليوم ٢٥" or "۲۵" → 25; nothing readable, or not 1–31 → null. */
export function parseDayOfMonth(text: string): number | null {
  const d = Number(/\d{1,2}/.exec(latinDigits(text))?.[0]);
  return d >= 1 && d <= 31 ? d : null;
}

/** The first whole number in the text ("30", "٣٠ يومًا") → 30; none → null. */
export function parseWholeNumber(text: string): number | null {
  const m = /\d+/.exec(latinDigits(text));
  return m ? Number(m[0]) : null;
}

// ponytail: a typed date instead of a native picker (no DateTimePicker in the app). "1-3-2027", "1 mrt 2027",
// "1 march 2027" or "2027-03-01" → '2027-03-01'; an impossible date → null.
const MONTH_PREFIX: Record<string, number> = { jan: 1, feb: 2, maa: 3, mrt: 3, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12 };
export function parseEndDate(text: string): string | null {
  const s = latinDigits(text).trim().toLowerCase(); // "١-٣-٢٠٢٧" reads as 1-3-2027
  let parts: [number, number, number] | null = null; // y, m, d
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const numeric = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  const named = /^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/.exec(s);
  if (iso) parts = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (numeric) parts = [Number(numeric[3]), Number(numeric[2]), Number(numeric[1])];
  else if (named && MONTH_PREFIX[named[2].slice(0, 3)]) parts = [Number(named[3]), MONTH_PREFIX[named[2].slice(0, 3)], Number(named[1])];
  if (!parts) return null;
  const [y, m, d] = parts;
  if (m < 1 || m > 12 || d < 1 || d > new Date(y, m, 0).getDate()) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export const endDateText = (iso: string | null) => (iso ? `${Number(iso.slice(8, 10))}-${Number(iso.slice(5, 7))}-${iso.slice(0, 4)}` : '');

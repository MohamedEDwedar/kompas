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

import { cardLine } from './merchant';

/** The fields of a statement row that identify it (a ParsedEntry has them all). */
export interface KeyedRow { iban: string; bookingDate: string; valueDate: string | null; amountCents: number; descriptionRaw: string }

// Stable identity across re-imports and across formats, as both ABN AMRO formats write it: the account, the value
// day, the amount, for a card payment its terminal reference and minute (the same in the CAMT.053 and the MT940,
// whatever day either books it on), and which occurrence of all that it is, counted in the order given (one file):
// two € 0,20 payments at one terminal in one minute are two rows. The value day, because the MT940 gives a row its value day where the CAMT.053 gives the
// day it was booked. MT940 rows carry no bank reference, so the same days read from either format get the same keys.
export function statementKeys(entries: KeyedRow[]): string[] {
  const seen = new Map<string, number>();
  return entries.map((e) => {
    const card = cardLine(e.descriptionRaw);
    const base = `stmt:${e.iban}|${e.valueDate ?? e.bookingDate}|${e.amountCents}${card?.ref && card.at ? `|card:${card.ref}@${card.at}` : ''}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}|${n}`;
  });
}

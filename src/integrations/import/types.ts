import { cardLine } from '@/normalise/merchant';
import { sha256Hex } from '@/lib/hash';

// Provider-neutral statement types (AGENTS.md §6): what every statement importer returns, and the identity the import
// dedupes on. No bank or file format is named here. Pure: no I/O, nothing from src/data, React or Expo.

export class ImportError extends Error {
  constructor(public code: 'unknown-format' | 'malformed', detail?: string) {
    super(code + (detail ? `: ${detail}` : ''));
  }
}

export interface ParsedEntry { iban: string; bookingDate: string; valueDate: string | null; amountCents: number; currency: string; counterpartyName: string | null; counterpartyIban: string | null; descriptionRaw: string; externalRef: string | null; needsReview: boolean }
export interface ParsedStatement { iban: string; currency: string; namespace: string; entries: ParsedEntry[]; closingBalanceCents: number | null; closingBalanceDate: string | null }

export interface IStatementImporter {
  id: string;
  descriptor: { id: string; name: string; extensions: string[]; priority: number };
  sniff(head: string): boolean;
  parse(content: string): ParsedStatement[];
}

// '1234.56' → 123456, '12' → 1200, '0.5' → 50; anything else (a comma, a sign, three decimals) throws.
export function amountToCents(s: string): number {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(s).trim());
  if (!m) throw new ImportError('malformed', `amount ${s}`);
  return Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
}

// Structured remittance, in CAMT's AddtlNtryInf and MT940's :86: alike: ABN AMRO's
// "/TRTP/iDEAL/Wero/IBAN/NL…/BIC/…/NAME/Shop via Tikkie/REMI/…/EREF/…", ING's "/EREF/…//CNTP/NL…/INGBNL2A/Name///REMI/…"
// and Rabobank's "/EREF/…//ORDP//NAME/…/REMI/…" → its fields (the first of a code wins). Only the known field codes split,
// so a value with a slash ("iDEAL/Wero") stays whole. Empty for text that does not start with a known code.
const SLASH_CODES = 'TRTP|IBAN|BIC|NAME|REMI|EREF|MARF|CSID|ORDP|BENM|ADDR|ISDT|ULTC|ULTD|ULTB|PURP|RTRN|SVCL|CNTP|PREF|IREF|RTYP|ID';
export function slashFields(text: string): Map<string, string> {
  const f = new Map<string, string>();
  const t = text.trim();
  if (!new RegExp(`^/(?:${SLASH_CODES})/`).test(t)) return f;
  const re = new RegExp(`/(${SLASH_CODES})/([^]*?)(?=/(?:${SLASH_CODES})/|$)`, 'g');
  for (let m = re.exec(t); m; m = re.exec(t)) if (!f.has(m[1])) f.set(m[1], m[2].trim());
  return f;
}

// Stable identity across re-imports and across formats, as both ABN AMRO formats write it: the account, the value
// day, the amount, for a card payment its terminal reference and minute (the same in the CAMT.053 and the MT940,
// whatever day either books it on), and which occurrence of all that it is, counted in the order given (one file):
// two € 0,20 payments at one terminal in one minute are two rows. The value day, because the MT940 gives a row its value day where the CAMT.053 gives the
// day it was booked. MT940 rows carry no bank reference, so the same days read from either format get the same keys.
export function statementKeys(entries: ParsedEntry[]): string[] {
  const seen = new Map<string, number>();
  return entries.map((e) => {
    const card = cardLine(e.descriptionRaw);
    const base = `stmt:${e.iban}|${e.valueDate ?? e.bookingDate}|${e.amountCents}${card?.ref && card.at ? `|card:${card.ref}@${card.at}` : ''}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}|${n}`;
  });
}

// Bank connect's identity (Enable Banking rows): the bank's own reference when there is one, otherwise the
// counterparty IBAN and the first 80 characters of the normalised description. A statement import skips a row whose
// hash a bank sync already stored, so a connected bank and its file never land twice.
export function dedupeHash(e: ParsedEntry): string {
  const tail = e.externalRef ?? `${e.counterpartyIban ?? ''}|${e.descriptionRaw.toUpperCase().replace(/\s+/g, ' ').slice(0, 80)}`;
  return sha256Hex(`${e.iban}|${e.bookingDate}|${e.amountCents}|${tail}`);
}

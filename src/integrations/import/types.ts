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
  if (!m) throw new ImportError('malformed', 'amount');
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

// Bank connect's identity (Enable Banking rows): the bank's own reference when there is one, otherwise the
// counterparty IBAN and the first 80 characters of the normalised description. A statement import skips a row whose
// hash a bank sync already stored, so a connected bank and its file never land twice.
export function dedupeHash(e: ParsedEntry): string {
  const tail = e.externalRef ?? `${e.counterpartyIban ?? ''}|${e.descriptionRaw.toUpperCase().replace(/\s+/g, ' ').slice(0, 80)}`;
  return sha256Hex(`${e.iban}|${e.bookingDate}|${e.amountCents}|${tail}`);
}

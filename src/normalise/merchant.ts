// Merchant identity from a bank row (phone spec §10.1): a stable key for rules and a display name. Pure —
// nothing from src/data, React or Expo. `transfer:own` rows get category `transfer` and never reach the LLM.
const CITIES = ['VEGHEL', 'AMSTERDAM', 'ROTTERDAM', 'DEN HAAG', 'UTRECHT', 'EINDHOVEN', 'TILBURG', 'GRONINGEN', 'BREDA', 'NIJMEGEN', 'DEN BOSCH', 'S-HERTOGENBOSCH', 'UDEN', 'OSS', 'HELMOND']; // ponytail: small list; extend from the owner's data when a city leaks into a key

export interface MerchantInput { counterpartyIban: string | null; counterpartyName: string | null; descriptionRaw: string; ownIbans: string[] }

// The merchant named in a bank description (ABN AMRO BEA/GEA card lines, SEPA "Naam:"), else the counterparty;
// "atm" for a cash withdrawal. Shared by the CAMT import and the bank-sync parsers (Phase 5).
export function rawName(i: MerchantInput): string | null {
  const d = i.descriptionRaw.replace(/\s+/g, ' ').trim();
  if (/^GEA,/i.test(d)) return 'atm';
  const bea = /^BEA, (?:Betaalpas|Apple Pay|Google Pay)\s+(.+?),PAS\d+/i.exec(d);
  if (bea) return bea[1];
  const naam = /Naam:\s*(.+?)(?:\s{2,}|\s+(?:Machtiging|Omschrijving|Kenmerk|IBAN|Incassant):|$)/i.exec(d);
  if (naam) return naam[1];
  return i.counterpartyName ?? null;
}
/**
 * The bank row's name comes from a SEPA transfer's or direct debit's "Naam:" line, not from a card payment: such a
 * name may be a private person's, like an `iban:` key's counterparty (stores follow-up, privacy).
 */
export function isTransferNamed(descriptionRaw: string): boolean {
  const d = descriptionRaw.replace(/\s+/g, ' ').trim();
  return !/^(GEA|BEA),/i.test(d) && /Naam:\s*\S/i.test(d);
}
export function normaliseName(s: string): string {
  let n = s.toUpperCase().replace(/[^A-Z0-9&.\- ]/g, ' ').replace(/\s+/g, ' ').trim();
  n = n.split(' ').filter((tok) => !/^\d+$/.test(tok) && !/^\d{3,5}$/.test(tok)).join(' ');
  for (const c of CITIES) n = n.replace(new RegExp(`\\s${c}$`), '');
  return n.trim();
}
export function merchantKey(i: MerchantInput): string {
  if (i.counterpartyIban && i.ownIbans.includes(i.counterpartyIban)) return 'transfer:own';
  if (i.counterpartyIban) return `iban:${i.counterpartyIban}`;
  const r = rawName(i);
  if (r === 'atm') return 'atm';
  return r ? `name:${normaliseName(r)}` : `name:${normaliseName(i.descriptionRaw).slice(0, 40) || 'UNKNOWN'}`;
}
/** The store key of a name from a receipt, an e-mail or a pay-later purchase: keyed like a bank row's name. */
export const storeKeyForName = (name: string): string => `name:${normaliseName(name)}`;

const title = (s: string) => s.toLowerCase().replace(/(^|\s|-)([a-z])/g, (_, p, c) => p + c.toUpperCase());
// Winkels (stores spec §2.1): no preset spellings. A new store starts as the title case of its own spelling;
// the owner's model and Jev then pick a better name from the owner's own variants (src/services/stores).
export function displayNameFrom(i: MerchantInput): string {
  if (i.counterpartyName) return i.counterpartyName.trim();
  const r = rawName(i);
  if (!r || r === 'atm') return r === 'atm' ? 'Geldautomaat' : title(normaliseName(i.descriptionRaw).slice(0, 40));
  return title(normaliseName(r));
}
export function stripPii(description: string): string {
  return description.replace(/\s+/g, ' ').replace(/\b[A-Z]{2}\d{2}[A-Z]{4}\d{10}\b/g, 'IBAN').replace(/Naam:\s*[A-Z]\.?\s?(?:de |van |der |den )?[A-Za-z-]+/g, 'Naam: [naam]').trim();
}

// Legal forms that make a counterparty name clearly a business's (a structural rule, not a brand list). A form
// written with dots also counts without them ("B.V." / "BV" / "b.v"); a form listed without dots counts only as
// written, so a person's initials ("A.B. Jansen") never read as "AB".
const LEGAL_FORMS_DOTTED = ['B.V.', 'N.V.', 'V.O.F.', 'C.V.', 'S.A.R.L.'];
const LEGAL_FORMS = ['BV', 'NV', 'VOF', 'CV', 'SARL', 'Stichting', 'Vereniging', 'Coöperatie', 'GmbH', 'AG', 'AB', 'SA', 'SE', 'Ltd', 'Limited', 'LLC', 'Inc', 'PLC', 'Oy', 'AS', 'ApS'];
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const FORMS = new Set(LEGAL_FORMS.map(fold));
const DOTTED = new Set(LEGAL_FORMS_DOTTED.map((f) => fold(f).replace(/\./g, '')));

/** Whether a counterparty name carries a legal-form token as a whole word (Klarna Bank AB, Ziggo B.V.). */
export function isBusinessName(name: string): boolean {
  return name.split(/[\s,;:()\/&+]+/).some((raw) => {
    const w = fold(raw);
    if (FORMS.has(w)) return true;
    // "b.v." / "b.v" / "bv.": letters with optional dots between and after them.
    return /^([a-z]\.?)+$/.test(w) && w.includes('.') && DOTTED.has(w.replace(/\./g, ''));
  });
}

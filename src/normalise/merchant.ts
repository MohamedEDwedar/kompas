import { ibanRegex } from '@/lib/iban';
import { isIntermediary } from './intermediary';
// Merchant identity from a bank row (phone spec §10.1): a stable key for rules and a display name. Pure —
// nothing from src/data, React or Expo. `transfer:own` rows get category `transfer` and never reach the LLM.
const CITIES = ['VEGHEL', 'AMSTERDAM', 'ROTTERDAM', 'DEN HAAG', 'UTRECHT', 'EINDHOVEN', 'TILBURG', 'GRONINGEN', 'BREDA', 'NIJMEGEN', 'DEN BOSCH', 'S-HERTOGENBOSCH', 'UDEN', 'OSS', 'HELMOND']; // ponytail: small list; extend from the owner's data when a city leaks into a key

export interface MerchantInput { counterpartyIban: string | null; counterpartyName: string | null; descriptionRaw: string; ownIbans: string[] }

// An ABN AMRO card line: BEA (in a shop), ECOM (online), GEA (cash). Two layouts, matched alike once spaces collapse:
// "BEA, Betaalpas   SHOP 12 CITY,PAS123   NR:8H2K3L, 12.09.26/14:31   CITY" (until 2025) and
// "BEA, Google Pay  Shop 12 City   NR:87105686, 30.05.26/14:10   CITY, LAND: NLD   KAARTNUMMER: **3308" (now).
export interface CardLine { kind: 'BEA' | 'ECOM' | 'GEA'; method: string; merchant: string; city: string | null; country: string | null; at: string | null; ref: string | null }
const CARD_HEAD = /^(BEA|ECOM|GEA)\s*,\s*(Betaalpas|Creditcard|[A-Za-z]+ Pay)\s+(.+?)\s*(?:,PAS\d+|\bNR:|$)/i;
const CARD_TAIL = /\bNR:\s*(\S*?)\s*,\s*(\d{1,2})\.(\d{1,2})\.(\d{2})\/(\d{1,2}):(\d{2})\s*(.*?)\s*(?:,\s*LAND:\s*([A-Z]{3}))?(?=\s+KAARTNUMMER|\s+TERUGBOEKING|\s+KOSTEN|$)/i;
// The payment terminal's provider in front of the shop: CCV ("BCK", "CCV"), Lightspeed ("LS"), SumUp, Zettle, Square,
// and any "CODE*" ("NEU*Madurodam", "GOOGLE*Google One").
const TERMINAL = /^(?:(?:BCK|CCV|LS|SUMUP|ZETTLE|IZ|SQ)(?:\s*[*_]\s*|\s+)|[A-Z0-9]{2,8}\*\s*)/i;
const METHOD: Record<string, string> = { betaalpas: 'Betaalpas', creditcard: 'Creditcard', 'apple pay': 'Apple Pay', 'google pay': 'Google Pay' };
const pad2 = (s: string) => s.padStart(2, '0');
export function cardLine(descriptionRaw: string): CardLine | null {
  const d = descriptionRaw.replace(/\s+/g, ' ').trim();
  const h = CARD_HEAD.exec(d);
  if (!h) return null;
  const t = CARD_TAIL.exec(d);
  const city = t?.[7]?.trim() || null;
  // The shop's own name often ends with its city ("Lidl 109 Veghel" in VEGHEL): the city is the place, not the shop.
  const shop = city && h[3].toUpperCase().endsWith(` ${city.toUpperCase()}`) ? h[3].slice(0, -city.length - 1).trim() : h[3].trim();
  const merchant = shop.replace(TERMINAL, '').trim() || shop;
  const method = METHOD[h[2].toLowerCase()] ?? h[2].replace(/\b\w/g, (c) => c.toUpperCase());
  return { kind: h[1].toUpperCase() as CardLine['kind'], method, merchant, city, country: t?.[8] ?? null, at: t ? `20${t[4]}-${pad2(t[3])}-${pad2(t[2])}T${pad2(t[5])}:${t[6]}` : null, ref: t?.[1] || null };
}

// The payee behind a collecting payment service: "Kees Voorbeeld via Tikkie" → "Kees Voorbeeld". Null when there is none.
const viaPayee = (name: string | null) => (name ? /^(.+?)\s+via\s+\S/i.exec(name.trim())?.[1] ?? null : null);
// An account that collects for many payees: its IBAN names no shop (Adyen's ADYB accounts, or a name "… via …" or of a
// known payment service). Such a row is keyed by the payee's name.
function collects(i: MerchantInput): boolean {
  if (i.counterpartyIban && /^[A-Z]{2}\d{2}ADYB/.test(i.counterpartyIban)) return true;
  return !!i.counterpartyName && (viaPayee(i.counterpartyName) != null || isIntermediary(i.counterpartyName, ''));
}

// The merchant named in a bank description (ABN AMRO BEA/ECOM/GEA card lines, SEPA "Naam:"), else the counterparty
// (the payee when a payment service collected); "atm" for a cash withdrawal. Shared by the statement import and the
// bank-sync parsers (Phase 5).
export function rawName(i: MerchantInput): string | null {
  const card = cardLine(i.descriptionRaw);
  if (card) return card.kind === 'GEA' ? 'atm' : card.merchant;
  const d = i.descriptionRaw.replace(/\s+/g, ' ').trim();
  const naam = /Naam:\s*(.+?)(?:\s{2,}|\s+(?:Machtiging|Omschrijving|Kenmerk|IBAN|BIC|Incassant):|$)/i.exec(d);
  if (naam) return viaPayee(naam[1]) ?? naam[1];
  if (i.counterpartyName) return viaPayee(i.counterpartyName) ?? i.counterpartyName;
  // No counterparty (the bank's own fees, a correction): the line's first column, before the amounts that follow it.
  const first = i.descriptionRaw.trim().split(/\s{2,}/);
  return first.length > 1 && first[0].length >= 3 ? first[0] : null;
}
/**
 * The bank row's name comes from a SEPA transfer's or direct debit's "Naam:" (or structured "/NAME/") field, not from a
 * card payment: such a name may be a private person's, like an `iban:` key's counterparty (stores follow-up, privacy).
 */
export function isTransferNamed(descriptionRaw: string): boolean {
  const d = descriptionRaw.replace(/\s+/g, ' ').trim();
  return !cardLine(d) && (/Naam:\s*\S/i.test(d) || /\/NAME\/\s*[^/\s]/.test(d));
}
// The bank's own words for a payment by card, where each export puts them first: "Betaalautomaat" (ING, Rabobank, Triodos), "Card payment" (bunq), CARD_PAYMENT (Revolut),
// "BEA ·" (ASN); ABN AMRO's lines are read by cardLine.
const CARD_WORDS = /^(?:betaalautomaat\b|card[_ ]payment\b|BEA\s+·)/i;
/** The bank says that this was paid by card: whoever got it runs a shop. Cash from a machine is not. */
export function isCardPayment(descriptionRaw: string): boolean {
  const line = cardLine(descriptionRaw);
  return line ? line.kind !== 'GEA' : CARD_WORDS.test(descriptionRaw.trim());
}
export function normaliseName(s: string): string {
  let n = s.toUpperCase().replace(/[^A-Z0-9&.\- ]/g, ' ').replace(/\s+/g, ' ').trim();
  n = n.split(' ').filter((tok) => !/^\d+$/.test(tok) && !/^\d{3,5}$/.test(tok)).join(' ');
  for (const c of CITIES) n = n.replace(new RegExp(`\\s${c}$`), '');
  return n.trim();
}
export function merchantKey(i: MerchantInput): string {
  if (i.counterpartyIban && i.ownIbans.includes(i.counterpartyIban)) return 'transfer:own';
  if (i.counterpartyIban && !collects(i)) return `iban:${i.counterpartyIban}`;
  const r = rawName(i);
  if (r === 'atm') return 'atm';
  return r ? `name:${normaliseName(r) || 'UNKNOWN'}` : `name:${normaliseName(i.descriptionRaw).slice(0, 40) || 'UNKNOWN'}`;
}
/** The store key of a name from a receipt, an e-mail or a pay-later purchase: keyed like a bank row's name. */
export const storeKeyForName = (name: string): string => `name:${normaliseName(name)}`;

const title = (s: string) => s.toLowerCase().replace(/(^|\s|-)([a-z])/g, (_, p, c) => p + c.toUpperCase());
// Winkels (stores spec §2.1): no preset spellings. A new store starts as the title case of its own spelling;
// the owner's model and Jev then pick a better name from the owner's own variants (src/services/stores).
export function displayNameFrom(i: MerchantInput): string {
  if (i.counterpartyName) return (viaPayee(i.counterpartyName) ?? i.counterpartyName).trim();
  const r = rawName(i);
  if (!r || r === 'atm') return r === 'atm' ? 'Geldautomaat' : title(normaliseName(i.descriptionRaw).slice(0, 40));
  return title(normaliseName(r));
}
// The name after "Naam:" goes up to the next field label (or the end), so a surname and a middle name go too.
const NAME_FIELD = /Naam:\s*.+?(?=\s(?:Omschrijving|IBAN|Kenmerk|Machtiging|BIC|Naam|Datum|Referentie|Betalingskenmerk|Incassant)\b|$)/g;
export function stripPii(description: string): string {
  return description.replace(/\s+/g, ' ').replace(ibanRegex(), 'IBAN').replace(NAME_FIELD, 'Naam: [naam]').trim();
}

// Legal forms that make a counterparty name clearly a business's (a structural rule, not a brand list). A form
// written with dots also counts without them ("B.V." / "BV" / "b.v"); a form listed without dots counts only as
// written, so a person's initials ("A.B. Jansen") never read as "AB".
const LEGAL_FORMS_DOTTED = ['B.V.', 'N.V.', 'V.O.F.', 'C.V.', 'S.A.R.L.'];
const LEGAL_FORMS = ['BV', 'NV', 'VOF', 'CV', 'SARL', 'Stichting', 'Vereniging', 'Coöperatie', 'GmbH', 'AG', 'AB', 'SA', 'SE', 'Ltd', 'Limited', 'LLC', 'Inc', 'PLC', 'Oy', 'AS', 'ApS'];
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const FORMS = new Set(LEGAL_FORMS.map(fold));
const DOTTED = new Set(LEGAL_FORMS_DOTTED.map((f) => fold(f).replace(/\./g, '')));
// Forms that are a word or a first name too ("Ab de Vries"): no form when the name begins with one.
const NOT_FIRST = new Set(['ab', 'ag', 'as', 'sa', 'se', 'inc']);

/** Whether a counterparty name carries a legal-form token as a whole word (Klarna Bank AB, Ziggo B.V.). */
export function isBusinessName(name: string): boolean {
  return name.trim().split(/[\s,;:()\/&+]+/).some((raw, i) => {
    const w = fold(raw);
    if (FORMS.has(w)) return i > 0 || !NOT_FIRST.has(w);
    // "b.v." / "b.v" / "bv.": letters with optional dots between and after them.
    return /^([a-z]\.?)+$/.test(w) && w.includes('.') && DOTTED.has(w.replace(/\./g, ''));
  });
}

/**
 * How a bank row was paid, for the transaction detail (the shop's name never carries it): a card's method ("Google Pay",
 * "Apple Pay", or "Debit card" / "Credit card" for the card itself), the service a payment went through ("Tikkie" from
 * "… via Tikkie"), else "iDEAL", "Direct debit" or "Transfer". English: the caller shows it through tr(); a brand stays
 * as written. Null for a cash withdrawal or the bank's own line.
 */
export function paymentMethod(descriptionRaw: string, counterpartyName: string | null): string | null {
  const card = cardLine(descriptionRaw);
  if (card) return card.kind === 'GEA' ? null : card.method === 'Betaalpas' ? 'Debit card' : card.method === 'Creditcard' ? 'Credit card' : card.method;
  const via = counterpartyName ? /\svia\s+(.+)$/i.exec(counterpartyName.trim())?.[1] : undefined;
  if (via) return via;
  if (/iDEAL/i.test(descriptionRaw)) return 'iDEAL';
  if (/\bIncasso\b/i.test(descriptionRaw)) return 'Direct debit';
  if (/\bOverboeking\b/i.test(descriptionRaw)) return 'Transfer';
  return null;
}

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
/**
 * The bank says that the payee collected it: the type it starts with ("SEPA Incasso …", "/TRTP/SEPA Incasso …/", ING's "Incasso · …"), or the collector's own number.
 * Never the word anywhere: a transfer can say "incasso huur".
 */
export const isDirectDebit = (descriptionRaw: string): boolean =>
  /^\s*(?:\/TRTP\/)?(?:SEPA\s+)?incasso\b|\s·\s\/TRTP\/SEPA\s+incasso\b|\bincassant(?:\s?ID)?:\s*[A-Z]{2}\d{2}|\/CSID\/[A-Z]{2}\d{2}/i.test(descriptionRaw);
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

// Legal forms, a structural rule and no brand list. BV, NV, VOF, CV and SARL count with dots too ("B.V.", "b.v").
const FORMS = new Set(['bv', 'nv', 'vof', 'cv', 'sarl', 'gmbh', 'ltd', 'limited', 'llc', 'inc', 'plc']);
const DOTTED = new Set(['bv', 'nv', 'vof', 'cv', 'sarl']);
// Forms that are a name as well (J. van As, Ab de Vries, Maria de Sá, Ayşe Ağ, Aydın Oy) or too short to trust: only right behind a word that says company.
const FORMS_OR_NAMES = new Set(['ab', 'as', 'sa', 'se', 'ag', 'oy', 'aps', 'kg']);
const COMPANY_WORDS = new Set(['bank', 'banking', 'holding', 'holdings', 'group', 'groep', 'gruppe', 'groupe', 'payment', 'payments', 'insurance', 'versicherung', 'services', 'international', 'airlines', 'telecom', 'software', 'co', 'co.']);
const BODIES = new Set(['stichting', 'vereniging', 'coöperatie', 'cooperatie']);
const TITLED = /^(?:de heer|dhr|hr|mevrouw|mevr|mw|mej|mr|familie|fam)\b/;
const REQUEST = /\b(?:tikkie|betaalverzoek|payment request)\b/;
// Accounts that hold money for others, beside the shops' payment services (intermediary.ts). ponytail: a short list that is never complete.
const HOLDS_FOR_OTHERS = /derdengelden|betaalplatform|payment platform|\bbunq\b|remitly|western union|moneygram|worldremit|\b(?:transfer)?wise\b/;
// A second party in the name: who the money is for ("… inz. L. Jansen"), who collects it ("… via Mollie"), or the other holder of the account.
const SECOND_PARTY = /\s(?:via|inz[.:]?|inzake|namens|tnv|t\.n\.v\.|t\/a|h\/o|c\/o|e\/o|en\/of)\s/;

/**
 * Whether a counterparty name is surely a business's: its last word is a legal form behind another word (Klarna Bank AB, Ziggo B.V.), or it starts with what such a body
 * is (Stichting Woonzorg). The one rule for what may leave the phone by name, so in doubt it is a person's: a form elsewhere can be initials (Hr B.V. Jansen), some
 * forms are names, and an account that collects for others (Tikkie B.V.) does not say who gets the money. Of two parties both must be a business or collect for one.
 */
export function isBusinessName(name: string): boolean {
  const n = name.normalize('NFC').trim().toLowerCase();
  if (TITLED.test(n) || REQUEST.test(n)) return false;
  const collects = (x: string) => isIntermediary(x, '') || HOLDS_FOR_OTHERS.test(x);
  const parties = n.split(SECOND_PARTY);
  if (parties.length > 1) return parties.some((p) => isBusinessName(p)) && parties.every((p) => isBusinessName(p) || collects(p));
  if (collects(n)) return false;
  const words = n.split(/[\s,;:()\/&+]+/).filter(Boolean);
  if (words.length < 2) return false;
  const last = words[words.length - 1];
  return BODIES.has(words[0]) || FORMS.has(last) || DOTTED.has(last.replace(/\./g, '')) || (FORMS_OR_NAMES.has(last) && COMPANY_WORDS.has(words[words.length - 2]));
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

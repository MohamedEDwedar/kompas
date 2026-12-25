import { isOwnersPlanRow } from '@/data/repos/planWrite';
import type { transactions } from '@/data/schema';
import { slashFields } from '@/integrations/import';
import type { FlowItem } from '@/integrations/translate';
import { isIntermediary } from '@/normalise/intermediary';
import { cardLine, rawName } from '@/normalise/merchant';

// The descriptive part of a bank row: the only part of it that may be translated. A card line (BEA, ECOM, GEA) and every
// other field carry the shop, a person, an account or a reference. A row without these labels (the files of ING and
// Rabobank, Enable Banking's general form) gives nothing until real ones have been read.

// Everything from the next label on is another field, whatever stands in it.
const NEXT = 'Kenmerk|Machtiging(?: ?ID)?|Machtigingskenmerk|IBAN|BIC|Incassant(?: ?ID)?|Crediteur(?: ?ID)?|Naam|Tegenrekening|Rekening|Datum|Valutadatum|Transactiedatum|Datum/Tijd|Referentie|Betalingskenmerk|Kosten|Koers|Bedrag|Kaartnummer|Pasnummer|Pasvolgnr|Volgnummer|Transactie|Terminal|Term|Land|Omschrijving';
const DESCRIPTION = new RegExp(`(?:^|\\s)Omschrijving:(?! ?(?:${NEXT}) ?:) ?(.+?)(?= (?:· )?(?:${NEXT}) ?:|$)`, 'i');

/** The free text of `description_raw` as received (not masked), or '' when there is none. */
export function bankFreeText(descriptionRaw: string): string {
  const d = descriptionRaw.replace(/\s+/g, ' ').trim();
  if (!d || cardLine(d)) return '';
  const labelled = DESCRIPTION.exec(d);
  if (labelled) return labelled[1].replace(/ ·$/, '').trim();
  // Structured remittance ("/TRTP/…/REMI/Huur september/EREF/…"); a CAMT row can have its own text in front: "<text> · /TRTP/…".
  const at = d.startsWith('/') ? 0 : d.indexOf(' · /') + 3;
  if (at === 2) return '';
  return (slashFields(d.slice(at)).get('REMI') ?? '').replace(/^USTD\/\//, '').replace(/\/+$/, '').trim();
}

/** A request for money, whoever's account it goes through. */
const REQUEST = /\b(?:tikkie|betaalverzoek|payment request)\b/i;

// ponytail: from here to `company` this is `isBusinessName` as known-problems-2 has it (normalise/merchant.ts, S-37 and S-40), word for word; when that is in
// main, `company` becomes `isBusinessName` and these lines go.
const FORMS = new Set(['bv', 'nv', 'vof', 'cv', 'sarl', 'gmbh', 'ltd', 'limited', 'llc', 'inc', 'plc']);
const DOTTED = new Set(['bv', 'nv', 'vof', 'cv', 'sarl']);
// Forms that are a name as well (J. van As, Ab de Vries, Maria de Sá) or too short to trust: only right behind a word that says company.
const FORMS_OR_NAMES = new Set(['ab', 'as', 'sa', 'se', 'ag', 'oy', 'aps', 'kg']);
const COMPANY_WORDS = new Set(['bank', 'banking', 'holding', 'holdings', 'group', 'groep', 'gruppe', 'groupe', 'payment', 'payments', 'insurance', 'versicherung', 'services', 'international', 'airlines', 'telecom', 'software', 'co', 'co.']);
const BODIES = new Set(['stichting', 'vereniging', 'coöperatie', 'cooperatie']);
const TITLED = /^(?:de heer|dhr|hr|mevrouw|mevr|mw|mej|mr|familie|fam)\b/;
// Accounts that hold money for others, beside the shops' payment services (intermediary.ts): a short list that is never complete.
const HOLDS_FOR_OTHERS = /derdengelden|betaalplatform|payment platform|\bbunq\b|remitly|western union|moneygram|worldremit|\b(?:transfer)?wise\b/;
const SECOND_PARTY = /\s(?:via|inz[.:]?|inzake|namens|tnv|t\.n\.v\.|t\/a|h\/o|c\/o|e\/o|en\/of)\s/;
/**
 * Whether a name is surely a company's: its last word is a legal form behind another word, or it starts with what such a body is. In doubt it is a person's: a form
 * elsewhere can be initials, some forms are names, and an account that collects for others (Tikkie B.V.) does not say who gets the money. Of two parties both must be
 * a company or collect for one.
 */
function company(name: string): boolean {
  const n = name.normalize('NFC').trim().toLowerCase();
  if (TITLED.test(n) || REQUEST.test(n)) return false;
  const collects = (x: string) => isIntermediary(x, '') || HOLDS_FOR_OTHERS.test(x);
  const parties = n.split(SECOND_PARTY);
  if (parties.length > 1) return parties.some((p) => company(p)) && parties.every((p) => company(p) || collects(p));
  if (collects(n)) return false;
  const words = n.split(/[\s,;:()\/&+]+/).filter(Boolean);
  if (words.length < 2) return false;
  const last = words[words.length - 1];
  return BODIES.has(words[0]) || FORMS.has(last) || DOTTED.has(last.replace(/\./g, '')) || (FORMS_OR_NAMES.has(last) && COMPANY_WORDS.has(words[words.length - 2]));
}

export interface BankRow extends Pick<typeof transactions.$inferSelect, 'descriptionRaw' | 'source' | 'counterpartyName' | 'counterpartyIban' | 'merchantKey' | 'commitmentId'> {
  /** `commitments.detected_json` of the fixed cost the row belongs to: who made that cost. */
  commitmentDetected: string | null;
}
/**
 * What of a bank row may be offered for translation; null when it has no free text, and for a payment to or from a person that is
 * no fixed cost the owner made or edited (P-2, S-20, S-39: the detector records and links one by itself). Who is not surely a company
 * counts as a person, and both names a row can have must say so (S-40). Every caller asks this, the step and a page alike.
 */
export function bankItem(r: BankRow): FlowItem | null {
  const raw = r.source === 'manual' || r.merchantKey === '' ? '' : bankFreeText(r.descriptionRaw); // without a merchant key it is not read yet: nobody knows whom it is with
  const names = [r.counterpartyName, rawName({ ...r, ownIbans: [] })?.replace(/ ·$/, '')].filter((n): n is string => !!n); // "Naam: X B.V. · Omschrijving: …"
  const person = REQUEST.test(r.descriptionRaw) || !names.length || !names.every(company);
  if (!raw || (person && !(r.commitmentId !== null && isOwnersPlanRow(r.commitmentDetected)))) return null;
  return { kind: 'tx_text', raw, known: names, person };
}

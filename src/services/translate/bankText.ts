import type { transactions } from '@/data/schema';
import { slashFields } from '@/integrations/import';
import type { FlowItem } from '@/integrations/translate';
import { cardLine, isBusinessName, rawName } from '@/normalise/merchant';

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
/** Legal forms that are a name as well: "J. van As", "Ab de Vries", "Maria de Sá". */
const NAMES_TOO = /^(?:ab|as|sa|se|ag)$/;
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f.]/g, '').toLowerCase();
/**
 * Whether a payment is surely one with a company: its name ends in a legal form, or says what it is. Stricter than what the
 * app asks before it sends a payee's name (`maySendName`): initials ("Hr B.V. Jansen") and surnames read as a form there, and
 * a text about a person is worse than their name.
 */
function company(name: string | null): boolean {
  const words = (name ?? '').replace(/\s(?:via|inz\.?|inzake|namens|t\/a|h\/o)\s.*$/i, '').split(/[\s,;:()·]+/).filter(Boolean);
  if (words.some((w) => /^(?:stichting|vereniging|cooperatie)$/.test(plain(w)))) return true;
  const last = words[words.length - 1];
  return words.length > 1 && isBusinessName(last) && !NAMES_TOO.test(plain(last));
}

export type BankRow = Pick<typeof transactions.$inferSelect, 'descriptionRaw' | 'source' | 'counterpartyName' | 'counterpartyIban' | 'commitmentId'>;
/**
 * What of a bank row may be offered for translation; null when it has no free text, and for a payment to or from a person that is
 * no fixed cost (P-2, S-20). Who is not surely a company counts as a person. Every caller asks this, the step and a page alike.
 */
export function bankItem(r: BankRow): FlowItem | null {
  const raw = r.source === 'manual' ? '' : bankFreeText(r.descriptionRaw);
  const name = rawName({ ...r, ownIbans: [] });
  const person = REQUEST.test(r.descriptionRaw) || !company(name);
  if (!raw || (person && r.commitmentId === null)) return null;
  return { kind: 'tx_text', raw, known: [r.counterpartyName, name].filter((n): n is string => !!n), person };
}

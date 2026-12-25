import { isOwnersPlanRow } from '@/data/repos/planWrite';
import type { transactions } from '@/data/schema';
import { slashFields } from '@/integrations/import';
import type { FlowItem } from '@/integrations/translate';
import { cardLine, isBusinessName, rawName, REQUEST } from '@/normalise/merchant';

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


export interface BankRow extends Pick<typeof transactions.$inferSelect, 'descriptionRaw' | 'source' | 'counterpartyName' | 'counterpartyIban' | 'merchantKey' | 'commitmentId'> {
  /** `commitments.detected_json` of the fixed cost the row belongs to: who made that cost. */
  commitmentDetected: string | null;
}
/**
 * What of a bank row may be offered for translation; null when it has no free text, and for a payment to or from a person that is
 * no fixed cost the owner made or edited (P-2, S-20, S-39: the detector records and links one by itself). Who is not surely a company (isBusinessName, the app's one rule)
 * counts as a person, and both names a row can have must say so (S-40). Every caller asks this, the step and a page alike.
 */
export function bankItem(r: BankRow): FlowItem | null {
  const raw = r.source === 'manual' || r.merchantKey === '' ? '' : bankFreeText(r.descriptionRaw); // without a merchant key it is not read yet: nobody knows whom it is with
  const names = [r.counterpartyName, rawName({ ...r, ownIbans: [] })?.replace(/ ·$/, '')].filter((n): n is string => !!n); // "Naam: X B.V. · Omschrijving: …"
  const person = REQUEST.test(r.descriptionRaw.toLowerCase()) || !names.length || !names.every(isBusinessName);
  if (!raw || (person && !(r.commitmentId !== null && isOwnersPlanRow(r.commitmentDetected)))) return null;
  return { kind: 'tx_text', raw, known: names, person };
}

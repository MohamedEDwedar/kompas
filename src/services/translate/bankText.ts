import { slashFields } from '@/integrations/import';
import { cardLine } from '@/normalise/merchant';

// The descriptive part of a bank row: the only part of it that may be translated. A card line (BEA, ECOM, GEA) and every
// other field carry the shop, a person, an account or a reference. A row without these labels (the files of ING and
// Rabobank, Enable Banking's general form) gives nothing until real ones have been read (ruling P-12).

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

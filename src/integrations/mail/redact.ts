import { ibanRegex } from '@/lib/iban';
import { EMAIL, PHONE_INTL, PHONE_NL, POSTCODE } from '@/lib/pii';

// Privacy contract §25.6: before any text reaches a model, e-mail addresses, phone numbers, IBAN-like strings,
// BSN-like numbers, the name in a salutation line and a Dutch postcode (with the street and house number before
// it) are masked. A 9-digit number is masked only when it passes the BSN eleven-test, so the order numbers
// extraction needs survive. Dates, times and amounts are never touched.
const NINE = /\b\d{9}\b/g;
// "Beste Jan," / "Geachte heer De Vries," / "Dear Ms. Jansen," opening a line: the name up to the comma.
const SALUTATION = /^([ \t]*(?:Beste|Geachte|Hallo|Hoi|Hi|Dear))[ \t]+([^,\n:;!?]{1,60}),/gim;

const isBsn = (s: string) => [...s].reduce((sum, d, i) => sum + Number(d) * (i === 8 ? -1 : 9 - i), 0) % 11 === 0;

// E-mail addresses, IBANs, phone numbers and BSNs: masked for good, on every path.
const maskFixed = (text: string) => text
  .replace(EMAIL, '[email]')
  .replace(ibanRegex(), '[iban]')
  .replace(PHONE_INTL, '[tel]')
  .replace(PHONE_NL, '[tel]')
  .replace(NINE, (n) => (isBsn(n) ? '[num]' : n));

export function redact(text: string): string {
  return maskFixed(text)
    .replace(SALUTATION, '$1 …,')
    .replace(POSTCODE, '[adres]');
}

export interface Reversible { text: string; restore(s: string): string }

/**
 * The extraction path (extractTask): as redact, but a greeting's name and an address become numbered placeholders
 * (`[naam-1]`, `[adres-1]`; the same value twice is one placeholder) kept in a map on the phone, so `restore` can
 * put them back into what the model returns. A placeholder not in the map (one the model made up or changed) is
 * dropped with the space and punctuation it leaves, so a task never shows one; e-mail addresses, phones, IBANs and
 * BSNs never come back.
 */
export function redactReversible(text: string): Reversible {
  const values = new Map<string, string>();
  const ids = new Map<string, string>();
  const count = { naam: 0, adres: 0 };
  const hold = (kind: 'naam' | 'adres', original: string) => {
    const value = original.replace(/\s+/g, ' ').replace(/[\s,]+$/, '').trim();
    let id = ids.get(`${kind}:${value}`);
    if (!id) {
      id = `[${kind}-${++count[kind]}]`;
      ids.set(`${kind}:${value}`, id);
      values.set(id, value);
    }
    return id;
  };
  const out = maskFixed(text)
    .replace(SALUTATION, (_m, lead: string, name: string) => `${lead} ${hold('naam', name)},`)
    .replace(POSTCODE, (m) => hold('adres', m));
  const restore = (s: string) => {
    let dropped = false;
    const back = s.replace(/\[(?:naam|adres)-\d+\]/g, (id) => values.get(id) ?? ((dropped = true), ''));
    return dropped ? back.replace(/\s+([,.;:!?])/g, '$1').replace(/\s{2,}/g, ' ').replace(/^[\s,.;:]+|[\s,;:]+$/g, '') : back;
  };
  return { text: out, restore };
}

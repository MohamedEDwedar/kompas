// Privacy contract §25.6: before any text reaches a model, addresses, phone numbers, IBAN-like strings and
// BSN-like numbers are masked. A 9-digit number is masked only when it passes the BSN eleven-test, so the
// order numbers extraction needs survive.
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const IBAN = /\b[A-Z]{2}\d{2}[A-Z0-9]{4}\d{7}[A-Z0-9]{0,16}\b/g;
const PHONE_INTL = /\+\d{1,3}(?:[\s-]?\d){7,12}\b/g;
const PHONE_NL = /\b0[1-9](?:[\s-]?\d){8}\b/g;
const NINE = /\b\d{9}\b/g;

const isBsn = (s: string) => [...s].reduce((sum, d, i) => sum + Number(d) * (i === 8 ? -1 : 9 - i), 0) % 11 === 0;

export function redact(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(IBAN, '[iban]')
    .replace(PHONE_INTL, '[tel]')
    .replace(PHONE_NL, '[tel]')
    .replace(NINE, (n) => (isBsn(n) ? '[num]' : n));
}

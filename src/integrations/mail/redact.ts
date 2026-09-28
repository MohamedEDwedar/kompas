// Privacy contract §25.6: before any text reaches a model, e-mail addresses, phone numbers, IBAN-like strings,
// BSN-like numbers, the name in a salutation line and a Dutch postcode (with the street and house number before
// it) are masked. A 9-digit number is masked only when it passes the BSN eleven-test, so the order numbers
// extraction needs survive. Dates, times and amounts are never touched.
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const IBAN = /\b[A-Z]{2}\d{2}[A-Z0-9]{4}\d{7}[A-Z0-9]{0,16}\b/g;
const PHONE_INTL = /\+\d{1,3}(?:[\s-]?\d){7,12}\b/g;
const PHONE_NL = /\b0[1-9](?:[\s-]?\d){8}\b/g;
const NINE = /\b\d{9}\b/g;
// "Beste Jan," / "Geachte heer De Vries," / "Dear Ms. Jansen," opening a line: the name up to the comma.
const SALUTATION = /^([ \t]*(?:Beste|Geachte|Hallo|Hoi|Hi|Dear))[ \t]+[^,\n:;!?]{1,60},/gim;
// A postcode "1234 AB" / "1234AB" (upper case; never SA, SD or SS), optionally after "Straatnaam 12a," on the
// same or the previous line. Two-letter words that follow a year or a number in upper-case text (OM, EN, OP …)
// are not postcodes, and neither is a pair glued to a hyphen or more letters ("2026 NL-0042", "2026 EUR").
const WORD = "[A-Za-zÀ-ÿ'-]";
const STREET = `(?:(?:[A-ZÀ-Þ]${WORD}*\\.?|van|de|der|den|het|ter|ten)[ \\t]+){0,3}[A-ZÀ-Þ]${WORD}*[ \\t]+\\d{1,5}[a-zA-Z]?(?:[-/]\\d{1,4})?[ \\t]*,?[ \\t]*\\n?[ \\t]*`;
const NOT_POSTCODE = 'SA|SD|SS|OM|EN|OP|IN|TE|TO|AT|ON|OF|IS|BY|OR|AM|PM|AN|AS|IT|NO|UP|US|WE|HE|ME|MY|SO|DO|GO|BE';
const POSTCODE = new RegExp(`(?:${STREET})?\\b[1-9]\\d{3} ?(?!(?:${NOT_POSTCODE})\\b)[A-Z]{2}(?![\\w-])`, 'g');

const isBsn = (s: string) => [...s].reduce((sum, d, i) => sum + Number(d) * (i === 8 ? -1 : 9 - i), 0) % 11 === 0;

export function redact(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(IBAN, '[iban]')
    .replace(PHONE_INTL, '[tel]')
    .replace(PHONE_NL, '[tel]')
    .replace(NINE, (n) => (isBsn(n) ? '[num]' : n))
    .replace(SALUTATION, '$1 …,')
    .replace(POSTCODE, '[adres]');
}

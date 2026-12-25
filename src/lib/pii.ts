// The privacy patterns shared by every text that leaves the phone: mail to the owner's model (integrations/mail/redact.ts)
// and incoming texts to be translated (integrations/translate/mask.ts). IBANs are in lib/iban.ts.
// They are global: use them with replace / matchAll / search, never with test or exec (those remember where they stopped).

export const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
export const PHONE_INTL = /\+\d{1,3}(?:[\s-]?\d){7,12}\b/g;
export const PHONE_NL = /\b0[1-9](?:[\s-]?\d){8}\b/g;
// A postcode "1234 AB" / "1234AB" (upper case; never SA, SD or SS), optionally after "Straatnaam 12a," on the
// same or the previous line. Two-letter words that follow a year or a number in upper-case text (OM, EN, OP …)
// are not postcodes, and neither is a pair glued to a hyphen or more letters ("2026 NL-0042", "2026 EUR").
const WORD = "[A-Za-zÀ-ÿ'-]";
const STREET = `(?:(?:[A-ZÀ-Þ]${WORD}*\\.?|van|de|der|den|het|ter|ten)[ \\t]+){0,3}[A-ZÀ-Þ]${WORD}*[ \\t]+\\d{1,5}[a-zA-Z]?(?:[-/]\\d{1,4})?[ \\t]*,?[ \\t]*\\n?[ \\t]*`;
const NOT_POSTCODE = 'SA|SD|SS|OM|EN|OP|IN|TE|TO|AT|ON|OF|IS|BY|OR|AM|PM|AN|AS|IT|NO|UP|US|WE|HE|ME|MY|SO|DO|GO|BE';
export const POSTCODE = new RegExp(`(?:${STREET})?\\b[1-9]\\d{3} ?(?!(?:${NOT_POSTCODE})\\b)[A-Z]{2}(?![\\w-])`, 'g');

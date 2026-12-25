import { ibanRegex } from '@/lib/iban';
import { EMAIL, PHONE_INTL, PHONE_NL, POSTCODE } from '@/lib/pii';
import type { Target, TextKind } from './types';
import { CALENDAR, EVERYDAY, JOINERS, MONTH_NAMES_TOO, PARTICLES, TITLES } from './words';

// What of a received text may leave the phone (clarity spec section 8, "Privacy"; the contract is the table in
// __tests__/mask.test.ts). Every rule below marks a stretch of the text as private; what no rule marked is sent, a marked
// stretch becomes a placeholder ⟦n⟧ and its value stays here. The rules only add up: none can undo or cut into another's
// work, so their order does not matter.
//
// It does not know every name. A name that nothing gives away goes: the first word of a text, a name in small letters, a
// text all in capitals, a name on a product, a name in Arabic script without a title. The flow limits those (bank rows of
// transfers with people are not sent at all), so never write "names are removed" anywhere: "names we recognise are".
//
// The rules read a folded copy: accents off, full-width and Arabic digits as 0-9, one kind of dash and quote. It has the
// same length as the text, so a place in the copy is the same place in the text. No lookbehind and no \p{…}: Hermes.

type Span = [from: number, to: number];

export const PLACEHOLDER = /⟦(\d+)⟧/g;
const FSI = '\u2068';
const PDI = '\u2069';
const MAX_RAW = 2000;
const MAX_SENT = 500;

// ─── The text and its folded copy ───

// Soft hyphens, zero-width, direction and variation characters: nobody sees them, and one inside a number would hide it.
const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/g;
const tidy = (s: string) => s.replace(INVISIBLE, '').normalize('NFC').replace(/[\u0000-\u001F\u007F-\u009F⟦⟧]/g, ' ').replace(/\s+/g, ' ').trim();

const each = (from: string, to: string): [string, string][] => Array.from(from, (c) => [c, to]);
const SIGNS = new Map<string, string>([
  ...each('‘’‚‛ʼʹ′´‹›', "'"), ...each('“”„‟«»″', '"'), ...each('‐‑‒–—―−﹘﹣', '-'), ...each('…٬', '.'), ...each('،٫', ','), ...each('؛', ';'), ...each('؟', '?'), ...each('٪', '%'), ...each('×', 'x'),
  // Arabic letters people write in more than one way
  ...each('أإآٱ', 'ا'), ...each('ىی', 'ي'), ...each('ة', 'ه'), ...each('ک', 'ك'),
  // Latin letters that are no letter plus accent
  ...each('ßſ', 's'), ...each('æ', 'a'), ...each('Æ', 'A'), ...each('œø', 'o'), ...each('ŒØ', 'O'), ...each('đð', 'd'), ...each('ĐÐ', 'D'), ...each('þ', 't'), ...each('Þ', 'T'), ...each('ł', 'l'), ...each('Ł', 'L'), ...each('ıĳ', 'i'), ...each('Ĳ', 'I'), ...each('ħ', 'h'), ...each('Ħ', 'H'),
]);
function foldChar(c: string): string {
  const known = SIGNS.get(c);
  if (known) return known;
  const code = c.charCodeAt(0);
  if (code >= 0xff01 && code <= 0xff5e) return String.fromCharCode(code - 0xfee0); // full width
  if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
  if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
  const latin = (code >= 0xc0 && code <= 0x24f && code !== 0xf7) || (code >= 0x1e00 && code <= 0x1eff);
  if (!latin) return c;
  const base = c.normalize('NFD')[0];
  return /[A-Za-z]/.test(base) ? base : c === c.toLowerCase() ? 'x' : 'X';
}
const folded = new Map<string, string>();
const fold = (s: string) => s.replace(/[^\u0000-\u007F]/g, (c) => {
  let f = folded.get(c);
  if (f === undefined) folded.set(c, (f = foldChar(c)));
  return f;
});

// ─── The patterns, all on the folded copy ───
// In a pattern with groups the last group is what is private; the groups before it are the words that give it away.

const AR = '\\u0621-\\u065F\\u0670-\\u06D3';
const START = '(^|[^A-Za-z])';
const END = '(?![A-Za-z])';
const PART = "(?:van|von|de|den|der|het|ter|ten|te|el|al|ben|bin|la|le|du|di|da|dos|del|'t)";
/** Capitalised words with the parts of a surname between them. */
const NAME = `[A-Z][A-Za-z'-]+(?: (?:${PART} )*[A-Z][A-Za-z'-]+)*`;

// In every kind of text
const CREDITOR = /\b[A-Z]{2}\d{2}ZZZ[A-Z0-9]+/gi;
/** An IBAN with a space after the country: "NL 91 BANK 0417 1643 00". */
const SPACED_IBAN = /\b[A-Z]{2} ?\d{2} ?[A-Z]{4}(?: ?\d){6,10}(?!\d)/gi;
const SPACED_MAIL = /[^ ]* ?@ ?[^ ]*/g;
const SPELLED_MAIL = /[^ ]+ ?[([] ?(?:at|apenstaartje) ?[)\]] ?[^ ]+/gi;
/** A name behind a title or "in the name of", in small letters too. */
const TITLED = new RegExp(`${START}((?:dhr|mevr|mevrouw|meneer|(?:de )?heer|mw|mej|fam|drs|dr|prof|mr|mrs|ms|t\\.?n\\.?v|t\\.?a\\.?v|c\\/o|namens)(?:\\. ?| )(?:(?:dhr|mevr|mevrouw|meneer|(?:de )?heer|mw|mej|fam|familie|drs|dr|ir|ing|prof|mr|mrs|ms)(?:\\. ?| ))*)((?:[A-Za-z](?:\\. ?| ))*(?:${PART} )*[A-Za-z][A-Za-z'-]*)`, 'gi');
const VAN_DER = new RegExp(`${START}((?:van|von) (?:der|den|'t) [A-Za-z][A-Za-z'-]+)`, 'gi');
/** "Naam: …", "Bezorgadres: …": all of it, up to the next comma. */
const LABELLED = new RegExp(`${START}((?:[A-Za-z]*(?:naam|name|adres|address|persoon)|t\\.?n\\.?v|t\\.?a\\.?v|namens|ontvanger|recipient|besteller|klant|customer|contact|afzender|sender|aan|van|to|from|door|by|kassier|kassiere|medewerker|cashier|wachtwoord|password|الاسم|العنوان|المستلم)\\.? ?[:=] ?)([^,;|·]+)`, 'gi');
const MONTH = 'jan(?:uari|uary)?|feb(?:ruari|ruary)?|maart|march|mrt|mar|apr(?:il)?|mei|may|jun[ei]?|jul[iy]?|aug(?:ustus|ust)?|sept?(?:ember)?|o[kc]t(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const STREET_KIND = 'straat|str|laan|gracht|steeg|dreef|singel|plantsoen|weg|plein|kade|dijk|hof|pad|park|erf|veld|akker|markt|strasse|strase|allee|street|road|avenue|lane|boulevard|square';
/** A year or a day is no house number: "kerstmarkt 2026", "supermarkt 12-09-2026". */
const NO_HOUSE = `(?!(?:19|20)\\d\\d(?!\\d)|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d|\\d{1,2} (?:${MONTH})${END})`;
const STREET = new RegExp(`${START}([A-Za-z][A-Za-z'-]+(?:${STREET_KIND})\\.?,? (?:(?:nr|no|nummer|huisnummer)\\.? ?)?${NO_HOUSE}\\d{1,5}(?: ?[A-Za-z]${END})?(?: ?[-/] ?\\d{1,4}[A-Za-z]?${END})?)`, 'gi');
/** Without a number only the endings that are nothing but a street. */
const STREET_ALONE = new RegExp(`${START}([A-Za-z][A-Za-z'-]+(?:straat|laan|gracht|steeg|dreef|plantsoen|strasse|strase))${END}`, 'gi');
const LANE_OF = new RegExp(`${START}((?:laan|weg|plein|straat|kade|rue|avenue|boulevard|calle) (?:(?:van|der|de|den|het|du|la|des|op|aan) )*(?:[A-Za-z'-]+ ){1,2}\\d{1,5}[A-Za-z]?)${END}`, 'gi');
const ENGLISH_STREET = new RegExp(`(^|[^A-Za-z\\d])(\\d{1,5}[A-Za-z]? (?:[A-Za-z.'-]+ ){1,3}(?:street|road|avenue|lane|boulevard|drive|square))${END}`, 'gi');
const ENGLISH_STREET_NO = new RegExp(`${START}((?:[A-Za-z.'-]+ ){1,2}(?:street|road|avenue|lane|boulevard|drive|square),? \\d{1,5}[A-Za-z]?)${END}`, 'gi');
/** What follows a street: a postcode in any case, and the town. */
const AFTER_STREET = /^,? ?(\d{4} ?(?!(?:en|om|op|te|in|de|is|of)(?![A-Za-z]))[A-Za-z]{2}(?![A-Za-z]))(?:,? ([A-Za-z][A-Za-z'-]{2,}(?: (?:aan|den|de|op) [A-Za-z'-]+)*))?/i;
const ARABIC_TITLED = new RegExp(`(^|[^${AR}])((?:(?:ال|لل)(?:سيد|سيده|استاذ|استاذه|دكتور|دكتوره|انسه|حاج|حاجه|مهندس|مهندسه)|باسم) |[دام]\\. ?)([^ ,;]+(?: [^ ,;]+)?)`, 'g');
const ARABIC_STREET = new RegExp(`(^|[^${AR}])((?:شارع|حي|طريق|ميدان)(?: [^ ,;]+){1,3})`, 'g');

const LINK = /@|_|:\/\/|:\\\\|www\.|[A-Za-z0-9-]\.(?:nl|com|net|org|eu|be|de|fr|uk|io|info|biz|app|shop|store|online|link|site|me|ly|co|tv|gg|to)(?![A-Za-z])/i;
/** A letter or sign outside Latin, Arabic and plain punctuation: another script, an emoji, a raised, circled or drawn digit. */
const STRANGE = new RegExp(`[^ -~€£¥§°·${AR}]`);
const PRICE = /(^|[^A-Za-z])((?:[€£$¥]|(?:eur|usd|gbp)) ?-?\d[\d.,-]*)/gi;
const PRICE_AFTER = /(^|[^\d.,-])(\d[\d.,-]* ?(?:[€£$¥]|(?:euros?|eur|usd|gbp|ct|cts|cents?)(?![A-Za-z])|يورو|دولار|جنيه|ريال|درهم))/gi;
/** Five digits or more with nothing but signs and spaces between them. */
const DIGIT_RUN = /(^|[^A-Za-z\d])(\d(?:[ .,:;/()+-]{0,3}\d){4,})(?![A-Za-z\d])/g;

// Only in a bank or agenda text
const INITIALS = new RegExp(`${START}((?:[A-Z](?:\\. ?| )){1,5}(?:${PART} )*${NAME})`, 'g');
const DOTTED = /[A-Za-z]{2}\.[A-Za-z]{2}/;
/** Signs and numbers in front of the first word: "12-09-2026 Huur", "1e termijn". */
const LEAD = new RegExp(`^[^A-Za-z${AR}]+(?:e|de|ste|st|nd|rd|th|x)?[^A-Za-z${AR}]*$`, 'i');
const WORD = new RegExp(`[A-Za-z${AR}]+(?:['&-][A-Za-z${AR}]+)*`, 'g');
/** "O'Neill", "Anne-Fleur", "LisaJansen", "JJansen". */
const INNER_CAPITAL = new RegExp(`[a-z${AR}'&-][A-Z]|^[A-Z]{2,}[a-z]`);

// Only on an order or receipt line, where capitals and small numbers belong to the product
const QUANTITY = /^\(?(?:x?\d{1,3}|\d{1,4}(?:[.,]\d{1,2})?-?(?:x|st|stuks|g|gr|gram|kg|mg|ml|cl|dl|l|liter|cm|mm|m|w|v|gb|tb|inch|pack|%))\)?[.,;]?$/i;
const NUMBER_OF = new RegExp(`${START}([A-Za-z]*(?:nr|nrs|no|nummer|number|num|code|pin|cvc|cvv|ref|referentie|reference|kenmerk|klant|customer|order|bestelling|polis|policy|lid|member|pas|kaart|card|rekening|account|factuur|invoice|bon|kassa|tafel|table|imei|serial|ticket|boeking|booking|reservering|reservation|voucher|tel|telefoon|phone|mobiel|huis|kamer|room|bedrag|prijs|price|totaal|total|korting|discount|statiegeld|toeslag|tegoed|saldo|balance|waarde|borg|fooi|tip|vak|rij|stoel|zitplaats|seat|row|gate)[.:#]* ?(?:[:#] ?)?)([^ ]*\\d[^ ]*)`, 'gi');
const DAY = new RegExp(`(^|[^\\d.,])(\\d{1,2})(?:e|de|ste|st|nd|rd|th)? ?(?:van |of )?(?:${MONTH})${END}`, 'gi');
const DAY_AFTER = new RegExp(`${START}((?:${MONTH}) )(\\d{1,2})(?!\\d)`, 'gi');
/** With spaces no other rule sees a plate: "kenteken AB 12 CD". */
const PLATE = new RegExp(`${START}((?:kenteken|nummerbord|license plate|licence plate)[.:]* ?)((?=[^,]{0,8}\\d)(?:[A-Z\\d]{1,3}[ -]?){2,4})(?![A-Za-z\\d])`, 'gi');
const LINE_INITIALS = new RegExp(`${START}((?:[A-Z]\\. ?){1,5}(?:${PART} )*${NAME})`, 'g');
const FAMILY = new RegExp(`${START}([Ff]amilie |FAMILIE )((?:${PART} )+${NAME})`, 'g');
const DELIVERED = new RegExp(`${START}((?:[Bb]ezorg|[Vv]erzend|[Vv]erzond|[Ll]ever|[Gg]elever|[Aa]fhal|[Oo]phal|[Ss]hip|[Dd]eliver)[A-Za-z]* (?:bij|aan|naar|to|at|door|voor|for) )((?:${PART} )*${NAME})`, 'g');
/** What was engraved or printed for somebody: "Gravure: …", 'met tekst "…"'. */
const ENGRAVED = new RegExp(`${START}((?:gravure|gravering|graveren|engraving|tekst|text|opdruk|bedrukking|boodschap|message|initialen|initials|personalisatie|personalisation|personalization|naam|name)\\.?(?: ?[:=] ?| ?(?=")))([^,;|·]+)`, 'gi');
const TOWN = /^,? ?((?:[A-Z][A-Za-z.'-]*)(?: (?:aan|den|de|der|op|bij|van|[A-Z][A-Za-z.'-]*)){0,3})/;
/** Letters that make four digits a measure and not a postcode: "1000 ML". */
const MEASURE = /^\d{4} ?(?:ML|CL|DL|GR|KG|MG|GB|TB|MB|CM|MM|LM|ST)$/;

const EVERYWHERE = [CREDITOR, SPACED_IBAN, SPACED_MAIL, SPELLED_MAIL, TITLED, VAN_DER, LABELLED, STREET_ALONE, LANE_OF, ENGLISH_STREET, ENGLISH_STREET_NO, ARABIC_TITLED, ARABIC_STREET];
const ON_A_LINE = [PRICE, PRICE_AFTER, DIGIT_RUN, NUMBER_OF, PLATE, DAY, DAY_AFTER, LINE_INITIALS, FAMILY, DELIVERED, ENGRAVED];

// ─── Known names ───

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Names as patterns: each name whole, the payee before "via", and each of its words of three letters or more (a name
 * without any capital counts as if it had them). Any case, any accents, with an "s" behind it ("Saras", "Sara's").
 */
function knownPatterns(known: readonly string[]): RegExp[] {
  const names = new Set<string>();
  for (const raw of known) {
    const name = fold(tidy(raw));
    for (const whole of [name, name.replace(/ via .*$/i, '')]) if (whole.length >= 2) names.add(whole.toLowerCase());
    const small = name === name.toLowerCase();
    for (const w of name.split(new RegExp(`[^A-Za-z${AR}]+`))) {
      const low = w.toLowerCase();
      if (w.length >= 3 && (small || w[0] !== low[0]) && !PARTICLES.has(low) && !EVERYDAY.has(low)) names.add(low);
    }
  }
  const longest = [...names].sort((a, b) => b.length - a.length);
  const arabic = longest.filter((n) => /[\u0621-\u06D3]/.test(n)).map(escapeRe);
  const latin = longest.filter((n) => !/[\u0621-\u06D3]/.test(n)).map(escapeRe);
  return [
    ...(latin.length ? [new RegExp(`${START}((?:${latin.join('|')})(?:'?s)?)${END}`, 'gi')] : []),
    ...(arabic.length ? [new RegExp(`[^ ]*(?:${arabic.join('|')})[^ ]*`, 'g')] : []), // Arabic glues "to" and "and" to a name
  ];
}

// ─── Names by their shape (bank and agenda texts) ───

interface Word { s: string; low: string; from: number; to: number }

/**
 * Capitalised words that are not the first word, words in capitals between small letters, joined names; and the first word
 * when what follows shows that it is a name. `t` is the folded text with the chunks that are private already blanked out.
 * `opens`: where the first word of the text may stand, -1 for nowhere; behind `pattern`, a private value, it is no first word. `mixed`: the
 * text has small letters too. `bank`: a bank text, not an agenda text.
 */
function nameSpans(t: string, opens: number, pattern: number, mixed: boolean, bank: boolean): Span[] {
  const words: Word[] = Array.from(t.matchAll(WORD), (m) => ({ s: m[0], low: m[0].toLowerCase(), from: m.index, to: m.index + m[0].length }));
  const at = opens < 0 ? -1 : words.findIndex((w) => w.from >= opens);
  const first = at >= 0 && words[at].from <= pattern ? at : -1; // "0612345678 Lisa", "Kerkstraat 12 Lisa": not the first word
  const gap = (i: number) => t.slice(words[i].to, words[i + 1].from); // between word i and the next

  const looks = (i: number): boolean => {
    const { s, low } = words[i];
    if (s.length < 2 || low === 'id' || CALENDAR.has(low)) return false;
    const small = /[a-z]/.test(s);
    if (small && INNER_CAPITAL.test(s)) return true;
    if (!/^[A-Z]/.test(s)) return false;
    return small || (mixed && !(s.includes('&') && s.length <= 5)); // AT&T
  };
  const titleOf = (i: number) => TITLES.has(words[i].low) && i + 1 < words.length && /^\.? ?$/.test(gap(i)) && (looks(i + 1) || PARTICLES.has(words[i + 1].low));
  const sentence = (i: number) => /[.!?] ["'(]*$/.test(t.slice(Math.max(0, words[i].from - 4), words[i].from));
  const beforeAName = (i: number): boolean => {
    for (let j = i; j + 1 < words.length && /^ ?[,&+/-]? ?$/.test(gap(j)); j++) {
      if (looks(j + 1)) return true;
      if (!PARTICLES.has(words[j + 1].low) && !JOINERS.has(words[j + 1].low)) return false;
    }
    return false;
  };
  const isName = (i: number): boolean => {
    if (!looks(i) || titleOf(i)) return false;
    const { s, low, to } = words[i];
    const everyday = EVERYDAY.has(low) || TITLES.has(low);
    if (i !== first) return !(everyday && sentence(i));
    if (everyday) return false;
    return !/[a-z]/.test(s) || INNER_CAPITAL.test(s) || /'s$/.test(s) || MONTH_NAMES_TOO.has(low) || t[to] === ',' || beforeAName(i);
  };

  // A name shown once is a name wherever it stands in the text, as the first word and in small letters too. And a bank
  // text of one word that is no everyday word is more likely a name than something to translate.
  const bare = (i: number) => words[i].low.replace(/'s$/, '');
  const names = new Set(words.flatMap((w, i) => (w.s.length >= 3 && !EVERYDAY.has(w.low) && !PARTICLES.has(w.low) && isName(i) ? [bare(i)] : [])));
  const alone = bank && words.length === 1 && /^[A-Z][A-Za-z]/.test(words[0].s) && ![EVERYDAY, CALENDAR, TITLES].some((list) => list.has(words[0].low));
  const held = (i: number) => alone || isName(i) || names.has(bare(i));

  const spans: Span[] = [];
  for (let i = 0; i < words.length; i++) {
    if (!held(i)) continue;
    let a = i;
    while (a > 0 && gap(a - 1) === ' ' && PARTICLES.has(words[a - 1].low)) a--;
    if (i - a === 1 && words[a].s === 'van') a = i; // "verjaardag van Lisa": "of", no part of the name
    let b = i;
    for (let k = i + 1; k < words.length && gap(k - 1) === ' '; k++) {
      if (held(k)) b = k;
      else if (!PARTICLES.has(words[k].low)) break;
    }
    spans.push([words[a].from, words[b].to]);
    i = b;
  }
  return spans;
}

// ─── All rules together ───

const isLine = (kind: TextKind) => kind === 'order_line' || kind === 'receipt_line';

/** The private stretches of a folded text, in order, none touching another. */
function privateSpans(kind: TextKind, t: string, known: readonly string[]): Span[] {
  const line = isLine(kind);
  const spans: Span[] = [];
  // Brackets, quotes and the punctuation behind a value are no part of it.
  const hold = (from: number, to: number) => {
    while (from < to && /[\s.,;:)("'[<{]/.test(t[from])) from++;
    while (to > from && /[\s.,;:)\]"'!?>}]/.test(t[to - 1])) to--;
    if (from < to) spans.push([from, to]);
  };
  const mark = (re: RegExp, then?: (from: number, to: number) => void) => {
    for (const m of t.matchAll(re)) {
      const groups = m.slice(1).filter((g) => g !== undefined);
      const value = groups.length ? groups[groups.length - 1] : m[0];
      const from = m.index + groups.slice(0, -1).join('').length;
      hold(from, from + value.length);
      then?.(from, from + value.length);
    }
  };

  for (const re of [EMAIL, ibanRegex(), PHONE_INTL, PHONE_NL, ...EVERYWHERE, ...(line ? ON_A_LINE : [INITIALS]), ...knownPatterns(known)]) mark(re);
  mark(STREET, (from, to) => {
    const tail = AFTER_STREET.exec(t.slice(to, to + 80));
    if (tail) {
      const at = to + tail[0].length - (tail[2]?.length ?? 0);
      hold(to, tail[2] ? at : to + tail[0].length);
      if (tail[2]) hold(at, at + tail[2].length);
    }
    // "Lange Kerkstraat 12": on a line no other rule sees the words in front.
    if (line) for (let i = 0, end = from; i < 3; i++) {
      const w = /([A-Za-z][A-Za-z.'-]*) $/.exec(t.slice(Math.max(0, end - 40), end))?.[1];
      if (!w || !(/^[A-Z]/.test(w) || PARTICLES.has(w)) || EVERYDAY.has(w.toLowerCase())) break;
      end -= w.length + 1;
      hold(end, end + w.length);
    }
  });
  mark(POSTCODE, (from, to) => {
    const town = line && !MEASURE.test(t.slice(from, to)) ? TOWN.exec(t.slice(to, to + 80)) : null;
    if (town) hold(to, to + town[0].length);
  });
  if (line) {
    // "T.n.v. Lisa Jansen": the capitalised words behind the first one.
    mark(TITLED, (from, to) => { const more = new RegExp(`^ (?:(?:${PART}) )*${NAME}`).exec(t.slice(to, to + 80)); if (more) hold(from, to + more[0].length); });
  } else {
    // A payment request names the account holder right in front of the account: "…, S. de Boer, NL12…".
    for (const m of t.matchAll(ibanRegex())) {
      const field = /, *([^,]{1,60}?) *, *(?:IBAN:? *)?$/i.exec(t.slice(Math.max(0, m.index - 80), m.index));
      if (field) { const from = m.index - field[0].length + field[0].indexOf(field[1], 1); hold(from, from + field[1].length); }
    }
  }

  // Word by word: a digit, a link, a strange letter.
  const pattern = Math.min(Infinity, ...spans.map(([from]) => from)); // where the first private value the patterns found begins
  let rest = t.replace(POSTCODE, (m) => '|'.repeat(m.length)); // its letters are no name in front of the town
  let opens = 0;
  let leading = true;
  let before = false; // the chunk before was a number that is kept back
  for (const m of t.matchAll(/[^ ]+/g)) {
    const c = m[0];
    const digit = /\d/.test(c);
    const kept: boolean = STRANGE.test(c) || LINK.test(c) || (line ? digit && (!QUANTITY.test(c) || (before && /^\d{1,3}[.,;]?$/.test(c))) : digit || DOTTED.test(c));
    if (kept) {
      hold(m.index, m.index + c.length);
      rest = `${rest.slice(0, m.index)}${'|'.repeat(c.length)}${rest.slice(m.index + c.length)}`;
    }
    before = kept && digit;
    if (leading) {
      if (LEAD.test(c)) opens = m.index + c.length;
      else { leading = false; if (kept) opens = -1; }
    }
  }
  if (!line) {
    spans.push(...nameSpans(rest, opens, pattern, /[a-z]{2}|[\u0621-\u06D3]/.test(t), kind === 'tx_text')); // in a text all in capitals a capital says nothing
  }

  const out: Span[] = [];
  for (const [from, to] of spans.sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/**
 * A received text ready to send: `source` with a placeholder for every private stretch (also the key of the stored
 * translation), `tokens` the values in order, and whether there is anything to send. `known`: the names in the household;
 * for a bank row also its counterparty, for a receipt line the shop; whole names, this splits them.
 */
export function prepare(kind: TextKind, raw: string, known: readonly string[] = []): { source: string; tokens: string[]; sendable: boolean; listed: boolean } {
  const all = tidy(raw);
  const text = all.slice(0, MAX_RAW);
  const t = fold(text);
  const tokens: string[] = [];
  let source = '';
  let rest = '';
  let at = 0;
  for (const [from, to] of privateSpans(kind, t, known)) {
    tokens.push(text.slice(from, to));
    source += `${text.slice(at, from)}⟦${tokens.length}⟧`;
    rest += `${t.slice(at, from)} | `;
    at = to;
  }
  source += text.slice(at);
  rest += t.slice(at);
  const says = Array.from(rest.matchAll(WORD), (m) => m[0].toLowerCase()).some((w) => w.length >= 3 && !PARTICLES.has(w) && !TITLES.has(w));
  return { source, tokens, sendable: says && all.length <= MAX_RAW && source.length <= MAX_SENT, listed: false };
}

/**
 * The second check, on a text right before a request, whatever `prepare` did: true means do not send. Five digits in a
 * row, an amount, a link, an @, an IBAN, a phone number, a postcode or a known name; in a bank or agenda text (`kind`
 * given) any digit at all, because `prepare` leaves none there.
 */
export function leaks(source: string, known: readonly string[] = [], kind?: TextKind): boolean {
  const t = fold(tidy(source.replace(/⟦\d{1,3}⟧/g, '|')));
  if (/\d{5}/.test(t) || LINK.test(t) || (kind && !isLine(kind) && /\d/.test(t))) return true;
  return [DIGIT_RUN, PRICE, PRICE_AFTER, ibanRegex(), CREDITOR, SPACED_IBAN, PHONE_INTL, PHONE_NL, POSTCODE, ...knownPatterns(known)].some((re) => t.search(re) >= 0);
}

// ─── The wire and back ───

/** The text as Google gets it: HTML, every placeholder marked "do not translate". */
export const toWire = (source: string): string =>
  source.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(PLACEHOLDER, (m) => `<span translate="no">${m}</span>`);

const NAMED = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['nbsp', ' ']]);
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== '#') return NAMED.get(e.toLowerCase()) ?? m;
    const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  });
}

export const placeholders = (s: string): string[] => Array.from(s.matchAll(PLACEHOLDER), (m) => m[0]);

const TOUCHING = /[0-9A-Za-zÀ-ɏ⟧]⟦|⟧[0-9A-Za-zÀ-ɏ]/;
/**
 * A returned text (Google's or the model's) with its placeholders in our notation, or null when one was lost, repeated,
 * changed or made up: such a text would show another value than the received one. They may stand in another order.
 */
export function settle(out: string, source: string): string | null {
  let t = out.replace(INVISIBLE, '').replace(/⟦\s*([0-9\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]{1,3})\s*⟧/g, (_m, n: string) => `⟦${Number(fold(n))}⟧`);
  if (!TOUCHING.test(source)) t = t.replace(/([0-9A-Za-zÀ-ɏ⟧])(?=⟦)/g, '$1 ').replace(/⟧(?=[0-9A-Za-zÀ-ɏ])/g, '⟧ '); // the space next to a span is easily lost
  t = t.replace(/\s+/g, ' ').trim();
  const same = placeholders(t).sort().join() === placeholders(source).sort().join();
  return t && same && !/[⟦⟧]/.test(t.replace(PLACEHOLDER, '')) ? t : null;
}

/** Google's answer back to a stored text, or null (see settle). */
export const fromWire = (out: string, source: string): string | null => settle(decodeEntities(out.replace(/<[^>]*>/g, '')), source);

/** A stored text for one received text: its own values back in place, isolated in Arabic; an unknown placeholder goes. */
export function restore(text: string, tokens: string[], target: Target): string {
  return text
    .replace(PLACEHOLDER, (_m, n: string) => {
      const v = tokens[Number(n) - 1];
      return v === undefined ? '' : target === 'ar' ? `${FSI}${v}${PDI}` : v;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

const LETTER_OR_DIGIT = new RegExp(`[0-9A-Za-zÀ-ɏ\\u1E00-\\u1EFF\\u0660-\\u0669\\u06F0-\\u06F9${AR}]`);
/**
 * The owner's edit with the kept values of this text turned back into placeholders, every occurrence, whole words only,
 * the longest value first. A value of one or two characters is left alone: a "5" stands for too much.
 */
export function remask(edited: string, tokens: string[]): string {
  let s = tidy(edited);
  const byValue = new Map<string, number[]>();
  tokens.forEach((v, i) => { if (v.length > 2) byValue.set(v, [...(byValue.get(v) ?? []), i + 1]); });
  for (const [value, numbers] of [...byValue].sort((a, b) => b[0].length - a[0].length)) {
    let out = '';
    let at = 0;
    let used = 0;
    for (let i = s.indexOf(value); i !== -1; i = s.indexOf(value, i + value.length)) {
      if (LETTER_OR_DIGIT.test(s[i - 1] ?? ' ') || LETTER_OR_DIGIT.test(s[i + value.length] ?? ' ')) continue;
      out += `${s.slice(at, i)}⟦${numbers[Math.min(used++, numbers.length - 1)]}⟧`; // equal values: one placeholder each, the last one again
      at = i + value.length;
    }
    s = out + s.slice(at);
  }
  return s;
}

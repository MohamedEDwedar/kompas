import { ibanRegex } from '@/lib/iban';
import { PHONE_INTL, PHONE_NL } from '@/lib/pii';
import type { Target, TextKind } from './types';
import { ABBREVIATIONS, ALSO_SURNAMES, CALENDAR, EVERYDAY, JOINERS, MIDDLE, MONTH_NAMES_TOO, PARTICLES, STREET_WORDS, TITLES } from './words';

// What of a received text may leave the phone (clarity spec section 8, "Privacy"; the contract is the table in
// __tests__/mask.test.ts). Every rule below marks a stretch of the text as private; what no rule marked is sent, a marked
// stretch becomes a placeholder ⟦n⟧ and its value stays here. The rules only add up: none can undo or cut into another's
// work, so their order does not matter. They run again on what is left until they find nothing more; `leaks` is one more
// such run, on what is about to be sent.
//
// It does not know every name. A name that nothing gives away goes: the first word of a text in front of an ordinary
// word, a name in small letters, a name on a product, a name in Arabic script without a title. The flow limits those (bank
// rows of transfers with people), so never write "names are removed" anywhere: "names we recognise are".
//
// The rules read a folded copy: accents off, full-width and Arabic digits as 0-9, one kind of dash and quote. It has the
// same length as the text, so a place in the copy is the same place in the text. In it "|" stands for a value already
// kept back: a sign like any other, never part of a name. No lookbehind and no \p{…}: Hermes.

type Span = [from: number, to: number];

export const PLACEHOLDER = /⟦(\d+)⟧/g;
const FSI = '\u2068';
const PDI = '\u2069';
const MAX_RAW = 2000;
const MAX_SENT = 500;
/** Two rounds are the rule: one that finds everything, one that finds nothing more. */
const MAX_ROUNDS = 6;

// ─── The text and its folded copy ───

// Soft hyphens, zero-width, direction and variation characters: nobody sees them, and one inside a number would hide it.
const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/g;
const tidy = (s: string) => s.replace(INVISIBLE, '').normalize('NFC').replace(/[\u0000-\u001F\u007F-\u009F⟦⟧]/g, ' ').replace(/\s+/g, ' ').trim();

const pairs = (from: string, to: string): [string, string][] => Array.from(from, (c) => [c, to]);
const SIGNS = new Map<string, string>([
  ...pairs('‘’‚‛ʼʹ′´‹›', "'"), ...pairs('“”„‟«»″', '"'), ...pairs('‐‑‒–—―−﹘﹣', '-'), ...pairs('…٬', '.'), ...pairs('،٫', ','), ...pairs('؛', ';'), ...pairs('؟', '?'), ...pairs('٪', '%'), ...pairs('×', 'x'),
  // Arabic letters people write in more than one way
  ...pairs('أإآٱ', 'ا'), ...pairs('ىی', 'ي'), ...pairs('ة', 'ه'), ...pairs('ک', 'ك'),
  // Latin letters that are no letter plus accent
  ...pairs('ßſ', 's'), ...pairs('æ', 'a'), ...pairs('Æ', 'A'), ...pairs('œø', 'o'), ...pairs('ŒØ', 'O'), ...pairs('đð', 'd'), ...pairs('ĐÐ', 'D'), ...pairs('þ', 't'), ...pairs('Þ', 'T'), ...pairs('ł', 'l'), ...pairs('Ł', 'L'), ...pairs('ıĳ', 'i'), ...pairs('Ĳ', 'I'), ...pairs('ħ', 'h'), ...pairs('Ħ', 'H'),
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

// ─── Words ───

const AR = '\\u0621-\\u065F\\u0670-\\u06D3';
const WORD = new RegExp(`[A-Za-z${AR}]+(?:['&-][A-Za-z${AR}]+)*`, 'g');
/** A sticky pattern at one place of the text. */
const here = (re: RegExp, t: string, at: number) => { re.lastIndex = at; return re.exec(t); };
const NAME_WORD = /'t(?= )|[A-Za-z]+(?:['&-][A-Za-z]+)*/y;

/** Whether a word (in small letters) is sent wherever it stands; "foto's" counts as "foto", a word with a hyphen as its parts. */
const listed = (low: string): boolean =>
  low.replace(/'s$/, '').split(/['&-]/).every((w) => w === 'id' || EVERYDAY.has(w) || CALENDAR.has(w) || JOINERS.has(w) || PARTICLES.has(w) || (TITLES.has(w) && !ALSO_SURNAMES.has(w)));

/**
 * Where the name that starts at `from` ends; `from` when none starts there. Every word up to a sign, a number or a listed
 * word belongs to it, in any case; "van", "en" and "&" only when another word of the name follows.
 */
function nameEnd(t: string, from: number): number {
  let end = from;
  let at = from;
  for (let n = 0; n < 12; n++) {
    const w = here(NAME_WORD, t, at)?.[0];
    if (!w || here(/t\/m(?![A-Za-z])/iy, t, at)) break;
    const low = w.toLowerCase();
    at += w.length;
    if (!(PARTICLES.has(low) || (end > from && JOINERS.has(low)))) {
      if (w.length > 1 && (listed(low) || titleAt(t, at, low))) break;
      end = at;
    }
    const gap = here(w.length === 1 ? /\. ?| /y : / ?[&+/] ?| /y, t, at)?.[0];
    if (!gap) break;
    at += gap.length;
  }
  return end;
}
/** Whether the word that ends at `to` is used as a title: a name, or a value already kept back, follows it. */
function titleAt(t: string, to: number, low: string): boolean {
  if (!TITLES.has(low)) return false;
  const gap = here(/[.:/]? ?/y, t, to)![0].length;
  if (!gap) return false;
  if (t[to + gap] === '|') return true;
  const next = here(NAME_WORD, t, to + gap)?.[0].toLowerCase();
  return next !== undefined && (!listed(next) || PARTICLES.has(next));
}

// ─── The patterns, all on the folded copy ───
// In a pattern with groups the last group is what is private; the groups before it are the words that give it away.

const START = '(^|[^A-Za-z])';
/** For words with hyphens in them: it does not start again at every hyphen. */
const START_WORD = "(^|[^A-Za-z'-])";
const END = '(?![A-Za-z])';
const MONTH = 'jan(?:uari|uary)?|feb(?:ruari|ruary)?|maart|march|mrt|mar|apr(?:il)?|mei|may|jun[ei]?|jul[iy]?|aug(?:ustus|ust)?|sept?(?:ember)?|o[kc]t(?:ober)?|nov(?:ember)?|dec(?:ember)?';

// Values, in every kind of text
/** An IBAN with a space after the country: "NL 91 BANK 0417 1643 00". */
const SPACED_IBAN = /\b[A-Z]{2} ?\d{2} ?[A-Z]{4}(?: ?\d){6,10}(?!\d)/gi;
const SPACED_MAIL = /(^| )([^ ]* ?@ ?[^ ]*)/g;
const SPELLED_MAIL = /(^| )([^ ]+ ?[([] ?(?:at|apenstaartje) ?[)\]] ?[^ ]+)/gi;
const PLATE = new RegExp(`${START}((?:kenteken|nummerbord|license plate|licence plate)[a-z]*[.:]* ?)((?=[^,|]{0,8}\\d)(?:[A-Z\\d]{1,3}[ -]?){2,4})(?![A-Za-z\\d])`, 'gi');
/** What stands behind "code" or "wachtwoord", whatever it is. */
const SECRET = new RegExp(`${START_WORD}([A-Za-z-]*(?:codes?|wachtwoord|password|passwoord|voucher|token)${END}[.:#=]* ?(?:(?:is|nr\\.?|nummer) )?[:=]? ?)([^ |]+)`, 'gi');
const LINK = /@|_|:\/\/|:\\\\|www\.|[A-Za-z0-9-]\.(?:nl|com|net|org|eu|be|de|fr|uk|io|info|biz|app|shop|store|online|link|site|me|ly|co|tv|gg|to|pl|it|es|at|ch|se|dk|pt|cz|ie|us|ca|au|eg|ma|tr|ae|dev|page|club|blog|cloud|email|pro|xyz|top)(?![A-Za-z])/i;
/** A letter or sign outside Latin, Arabic and plain punctuation: another script, an emoji, a raised, circled or drawn digit. */
const STRANGE = new RegExp(`[^ -~€£¥§°·${AR}]`);
const DOTTED = /[A-Za-z]{2}\.[A-Za-z]{2}/;
const DOTTED_PATH = /[A-Za-z0-9-]{2}\.[A-Za-z]{2,}\//;

// People
const VAN_DER = new RegExp(`${START}((?:van|von) (?:der|den|'t) [A-Za-z][A-Za-z'-]+)`, 'gi');
/** "In the name of", "delivered to": a name follows, without a title. */
const ON_BEHALF = new RegExp(`${START}(?:t\\.?n\\.?v|t\\.?a\\.?v|t\\.?b\\.?v|c\\/o|p\\/a|(?:op|uit|in) naam van|voor rekening van|ten laste van|ten gunste van|in opdracht van|ten name van|ter attentie van|ten behoeve van|namens|on behalf of|in the name of)${END}\\.? ?:? ?`, 'gi');
const DELIVERED = new RegExp(`${START}(?:bezorg|verzend|verzond|lever|gelever|afhal|afgehaald|ophal|opgehaald|stuur|verstuur|opgestuur|verkocht|ship|deliver|sold|billed)[a-z]* (?:bij|aan|naar|to|at|door|voor|for|by) `, 'gi');
/** "Naam: …", "Reiziger: …", "Naam kind: …". */
const LABELLED = new RegExp(`${START}(?:[a-z]*(?:naam|name|adres|address|persoon)(?: [a-z]+)?|t\\.?n\\.?v|t\\.?a\\.?v|namens|klant|customer|contact|afzender|sender|kassier|kassiere|medewerker|cashier|lid|member|eigenaar|owner|${[...TITLES].join('|')}|الاسم|العنوان|المستلم)\\.? ?[:=] ?`, 'gi');
/** "Voor: …": a name only when no everyday word follows. */
const LABELLED_LOOSELY = new RegExp(`${START}(?:aan|van|voor|to|from|for|door|by|met) ?[:=] ?`, 'gi');
/** What was engraved or printed for somebody: "Gravure: …", 'met tekst "…"'. */
const ENGRAVED = new RegExp(`${START}(?:gravure|gravering|graveren|engraving|tekst|text|opdruk|bedrukking|boodschap|message|initialen|initials|personalisatie|personalisation|personalization|naam|name)\\.?(?: ?[:=] ?| ?(?="))`, 'gi');
/** Vowel signs and the stretch mark, that may stand behind any Arabic letter. */
const MARKS = '[\\u0640\\u064B-\\u065F\\u0670]*';
const arabic = (words: string) => words.split(' ').map((w) => Array.from(w, (c) => c + MARKS).join('')).join('|');
const ARABIC_TITLE = new RegExp(`(^|[^${AR}])(?:[وفبكل]{0,2}(?:ا?ل)?(?:${arabic('سيد سيده استاذ استاذه دكتور دكتوره انسه حاج حاجه مهندس مهندسه شيخ شيخه مدام ابو ام عم عمه خال خاله')})|${arabic('باسم')}|[دام](?=[./]))(?:[./] ?| )`, 'g');
const ARABIC_NAME = /[^ ,;.:|()/\d]+(?: [^ ,;.:|()/\d]+)*/y;

// Addresses
const STREET_KIND = 'straat|str|laan|gracht|steeg|dreef|singel|plantsoen|weg|plein|kade|dijk|hof|pad|park|erf|veld|akker|markt|strasse|strase|allee|street|road|avenue|lane|boulevard|square';
/** A house number; a year or a day is none: "kerstmarkt 2026", "supermarkt 12-09-2026". */
const HOUSE = `\\.?,? (?:(?:nr|no|nummer|huisnummer)\\.? ?)?(?!(?:19|20)\\d\\d(?!\\d)|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d|\\d{1,2} (?:${MONTH})${END})\\d{1,5}(?: ?[A-Za-z]${END})?(?: ?[-/] ?\\d{1,4}[A-Za-z]?${END})?(?: (?:bis|hs|boven|beneden)${END})?`;
const STREET = new RegExp(`${START_WORD}(['-]*[A-Za-z][A-Za-z'-]+(?:${STREET_KIND})${HOUSE})`, 'gi');
/** "Oude Gracht 12": the kind of street is a word of its own. */
const STREET_APART = new RegExp(`${START_WORD}((?:straat|gracht|laan|weg|plein|markt|kade|dijk|singel|steeg|hof|park|pad|dreef|wal|haven|allee|steenweg)${HOUSE})`, 'gi');
/** Without a number only the endings that are nothing but a street. */
const STREET_ALONE = new RegExp(`${START_WORD}(['-]*[A-Za-z][A-Za-z'-]+(?:straat|laan|gracht|steeg|dreef|plantsoen|strasse|strase))${END}`, 'gi');
const LANE_OF = new RegExp(`${START}((?:laan|weg|plein|straat|kade|rue|avenue|boulevard|calle) (?:(?:van|der|de|den|het|du|la|des|op|aan) )*(?:[A-Za-z'-]+ ){1,2}\\d{1,5}[A-Za-z]?)${END}`, 'gi');
const ENGLISH_STREET = new RegExp(`(^|[^A-Za-z\\d])(\\d{1,5}[A-Za-z]? (?:[A-Za-z.'-]+ ){1,3}(?:street|road|avenue|lane|boulevard|drive|square))${END}`, 'gi');
const ENGLISH_STREET_NO = new RegExp(`${START}((?:[A-Za-z.'-]+ ){1,2}(?:street|road|avenue|lane|boulevard|drive|square),? \\d{1,5}[A-Za-z]?)${END}`, 'gi');
const ARABIC_STREET = new RegExp(`(^|[^${AR}])((?:${arabic('شارع حي طريق ميدان')})(?: [^ ,;|]+){1,3})`, 'g');
/** Four digits and two letters. lib/pii's pattern leaves out TE, BE, AN and others, for the order numbers in a mail. */
const POST = /(^|[^A-Za-z\d])([1-9]\d{3})[ -]?([A-Za-z]{2})(?![A-Za-z\d])/g;
const HOUSE_BEFORE = /(?:^|[^A-Za-z\d'-])([A-Za-z][A-Za-z'-]*),? \d{1,5}(?:[-/ ]?[A-Za-z\d]{1,4})?,? ?$/;
const UNITS = new Set(['ml', 'cl', 'dl', 'gr', 'kg', 'mg', 'gb', 'tb', 'mb', 'cm', 'mm', 'lm', 'st', 'km']);

// Only on an order or receipt line, where capitals and small numbers belong to the product
const PRICE = /(^|[^A-Za-z])((?:[€£$¥]|(?:eur|usd|gbp)) ?-?\d[\d.,-]*)/gi;
const PRICE_AFTER = /(^|[^\d.,-])(\d[\d.,-]* ?(?:[€£$¥]|(?:euros?|eur|usd|gbp|ct|cts|cents?)(?![A-Za-z])|يورو|دولار|جنيه|ريال|درهم))/gi;
/** Five digits or more with nothing but signs and spaces between them. */
const DIGIT_RUN = new RegExp(`(^|[^A-Za-z\\d])(\\d(?:[^A-Za-z${AR}\\d|]{0,3}\\d){4,})(?![A-Za-z\\d])`, 'g');
const QUANTITY = /^\(?(?:x?\d{1,3}|\d{1,4}(?:[.,]\d{1,2})?-?(?:x|st|stuks|g|gr|gram|kg|mg|ml|cl|dl|l|liter|cm|mm|m|w|v|gb|tb|inch|pack|%))\)?[.,;]?$/i;
/** A number behind a word that says it is an amount, a customer, a card, a seat: with every group of digits behind it. */
const NUMBER_OF = new RegExp(`${START}([A-Za-z]*(?:nr|nrs|no|nummer|number|num|codes?|pin|cvc|cvv|ref|referentie|reference|kenmerk|klant|customer|order|bestelling|polis|policy|lid|member|pas|kaart|card|rekening|account|factuur|invoice|bon|kassa|tafel|table|imei|serial|ticket|boeking|booking|reservering|reservation|voucher|tel|telefoon|phone|mobiel|huis|kamer|room|bedrag|prijs|price|totaal|total|korting|discount|statiegeld|toeslag|tegoed|saldo|balance|waarde|borg|fooi|tip|kosten|betaald|contant|geld|donatie|leeftijd|vak|rij|stoel|zitplaats|seat|row|gate)${END}[.:#]* ?(?:(?:van|voor|t\\.?w\\.?v|ter waarde van|a|is|nr|nummer|no|per [a-z]+)[.:#]* ?)?(?:[:#=] ?)?)([^ |]*\\d[^ |]*(?: (?:[xa] )?\\d[^ |]*)*)`, 'gi');
/** A gift card code without a digit in it: "Cadeaukaart XKQF-PLMW". */
const CARD_CODE = /(^|[^A-Za-z])([A-Za-z]*(?:kaart|Kaart|KAART|card|Card|CARD|bon|Bon|BON|ticket|Ticket|TICKET) )([A-Z]{2,}(?:-[A-Z]{2,})+)(?![A-Za-z])/g;
/** The same behind "ordernummer" or "kenmerk": "Ordernr XKQFPL". */
const REF_CODE = /(^|[^A-Za-z])([A-Za-z]*(?:nr|Nr|NR|nummer|Nummer|NUMMER|kenmerk|Kenmerk|KENMERK|ref|Ref|REF|referentie|Referentie|REFERENTIE|reference|Reference|REFERENCE)[.:#]* ?)([A-Z]{4,}(?:-[A-Z]+)*)(?![A-Za-z])/g;
const DAY = new RegExp(`(^|[^\\d.,])(\\d{1,2})(?:e|de|ste|st|nd|rd|th)? ?(?:van |of )?(?:${MONTH})${END}`, 'gi');
const DAY_AFTER = new RegExp(`${START}((?:${MONTH}) )(\\d{1,2})(?!\\d)`, 'gi');

const VALUES = [SPACED_IBAN, SPACED_MAIL, SPELLED_MAIL, PHONE_INTL, PHONE_NL];
const VALUES_ON_A_LINE = [PRICE, PRICE_AFTER, DIGIT_RUN];
const GIVEN_AWAY = [PLATE, SECRET, VAN_DER, STREET_ALONE, LANE_OF, ENGLISH_STREET, ENGLISH_STREET_NO, ARABIC_STREET];
const GIVEN_AWAY_ON_A_LINE = [NUMBER_OF, CARD_CODE, REF_CODE, DAY, DAY_AFTER];

/** Signs and numbers in front of the first word: "12-09-2026 Huur", "1e termijn". */
const LEAD = new RegExp(`^[^A-Za-z${AR}]+(?:(?:e|de|ste|st|nd|rd|th|x)[^A-Za-z${AR}]*)?$`, 'i');
/** "O'Neill", "Anne-Fleur", "LisaJansen", "JJansen". */
const INNER_CAPITAL = new RegExp(`[a-z${AR}'&-][A-Z]|^[A-Z]{2,}[a-z]`);

// ─── Known names ───

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isArabic = (s: string) => /[\u0621-\u06D3]/.test(s);
let compiled: { key: string; patterns: RegExp[] } = { key: '', patterns: [] };
/**
 * Names as patterns: each name whole, written as one word, the payee before "via", and each of its words of two letters or
 * more (a name without any capital counts as if it had them). Any case and accents, with an "s" behind it, spelled with
 * dots or spaces. Not a listed word or "van" of "Van Dijk": that would keep back every "van" there is.
 */
function knownPatterns(known: readonly string[]): RegExp[] {
  const key = known.join('\n');
  if (key === compiled.key) return compiled.patterns;
  const names = new Set<string>();
  for (const raw of known) {
    const name = fold(tidy(raw)).replace(new RegExp(MARKS, 'g'), '');
    for (const whole of [name, name.replace(/ via .*$/i, '')]) {
      if (whole.length >= 2) names.add(whole.toLowerCase());
      const joined = whole.replace(new RegExp(`[^A-Za-z${AR}]+`, 'g'), '');
      if (joined.length >= 4) names.add(joined.toLowerCase());
    }
    const small = name === name.toLowerCase();
    name.split(new RegExp(`[^A-Za-z${AR}]+`)).forEach((w, i) => {
      const low = w.toLowerCase();
      if (w.length >= 2 && (small || w[0] !== low[0]) && !listed(low) && (i === 0 || !MIDDLE.has(low))) names.add(low);
    });
  }
  const longest = [...names].sort((a, b) => b.length - a.length);
  const latin = longest.filter((n) => !isArabic(n));
  const spelled = latin.filter((n) => /^[a-z]{3,}$/.test(n)).map((n) => Array.from(n).join('(?:\\. ?|[ -])'));
  const patterns = [
    ...(latin.length ? [new RegExp(`${START}((?:${latin.map(escapeRe).join('|')})(?:'?s)?)${END}`, 'gi')] : []),
    ...(spelled.length ? [new RegExp(`${START}((?:${spelled.join('|')}))${END}`, 'gi')] : []),
    // Arabic glues "to" and "and" to a name, so the whole word is held.
    ...longest.filter(isArabic).map((n) => new RegExp(`[^ |]*(?:${Array.from(n, (c) => escapeRe(c) + MARKS).join('')})[^ |]*`, 'g')),
  ];
  compiled = { key, patterns };
  return patterns;
}

// ─── Names by their shape (bank and agenda texts) ───

interface Word { s: string; low: string; from: number; to: number }
interface Setting {
  /** Where the first word of the text may stand, -1 for nowhere; behind `pattern`, a private value, it is no first word. */
  opens: number;
  pattern: number;
  /** The text has small letters too. */
  mixed: boolean;
  bank: boolean;
  /** The text is a translation that came back, not a received text. */
  answer: boolean;
}

/**
 * Capitalised words that are not the first word, words in capitals between small letters, joined names; the first word when
 * what stands around it shows that it is a name; and in a text without small letters every word that is in no list.
 * `t` is the folded text with the chunks that are private already blanked out.
 */
function nameSpans(t: string, o: Setting): Span[] {
  const words: Word[] = Array.from(t.matchAll(WORD), (m) => ({ s: m[0], low: m[0].toLowerCase(), from: m.index, to: m.index + m[0].length }));
  const opening = o.opens < 0 ? -1 : words.findIndex((w) => w.from >= o.opens);
  const first = opening >= 0 && words[opening].from <= o.pattern ? opening : -1; // "0612345678 Lisa": not the first word
  const gap = (i: number) => t.slice(words[i].to, words[i + 1].from); // between word i and the next
  const part = (i: number) => PARTICLES.has(words[i].low) || MIDDLE.has(words[i].low);

  const looks = (i: number): boolean => {
    const { s, low } = words[i];
    if (s.length < 2 || low === 'id' || CALENDAR.has(low) || (o.answer && MONTH_NAMES_TOO.has(low))) return false;
    const small = /[a-z]/.test(s);
    if (small && INNER_CAPITAL.test(s)) return true;
    return /^[A-Z]/.test(s) && (small || !(s.includes('&') && s.length <= 5)); // AT&T
  };
  const sentence = (i: number) => /[.!?] ["'(]*$/.test(t.slice(Math.max(0, words[i].from - 4), words[i].from));
  const beforeAName = (i: number): boolean => {
    for (let j = i; j + 1 < words.length && /^ ?[,&+/-]? ?$/.test(gap(j)); j++) {
      if (looks(j + 1)) return true;
      if (!part(j + 1) && !JOINERS.has(words[j + 1].low)) return false;
    }
    return false;
  };
  const isName = (i: number): boolean => {
    const { s, low, to } = words[i];
    if (s.length < 2 || titleAt(t, to, low)) return false;
    if (!o.mixed) return !o.answer && !listed(low);
    if (!looks(i) || (listed(low) && sentence(i))) return false;
    if (i !== first) return true;
    if (o.answer || listed(low)) return false;
    if (!/[a-z]/.test(s) || INNER_CAPITAL.test(s) || /'s$/.test(s) || MONTH_NAMES_TOO.has(low) || beforeAName(i)) return true;
    // The first word has its capital from its place, so it stays in front of an ordinary word. In front of a sign, and in a
    // bank text behind or in front of a number or alone, it is more likely a name than something to translate.
    if (o.bank && o.opens > 0) return true;
    const rest = t.slice(to);
    if (/^ [a-z\u0621-\u06D3]/.test(rest)) return false;
    return o.bank || !/^[ .!?]*(?:\||$)|^[.!?] /.test(rest);
  };

  // A name shown once is a name wherever it stands in the text, as the first word and in small letters too.
  const bare = (i: number) => words[i].low.replace(/'s$/, '');
  const names = new Set(words.flatMap((w, i) => (w.s.length >= 3 && !listed(w.low) && isName(i) ? [bare(i)] : [])));
  const held = (i: number) => isName(i) || names.has(bare(i));

  const spans: Span[] = [];
  for (let i = 0; i < words.length; i++) {
    if (!held(i)) continue;
    let a = i;
    while (a > 0 && gap(a - 1) === ' ' && part(a - 1)) a--;
    if (i - a === 1 && words[a].s === 'van') a = i; // "verjaardag van Lisa": "of", no part of the name
    let b = i;
    for (let k = i + 1; k < words.length && gap(k - 1) === ' '; k++) {
      if (held(k)) b = k;
      else if (!part(k)) break;
    }
    spans.push([words[a].from, words[b].to]);
    i = b;
  }
  return spans;
}

// ─── All rules together ───

const isLine = (kind: TextKind) => kind === 'order_line' || kind === 'receipt_line';
const MIXED = /[a-z]{2}|[\u0621-\u06D3]/;

/**
 * One round: what is private in a folded text. `answer`: the text is a translation that came back; then only values, known
 * names and capitals count, not the words that give a name away in a received text.
 */
function privateSpans(kind: TextKind, t: string, known: readonly string[], answer = false): Span[] {
  const line = isLine(kind);
  const spans: Span[] = [];
  // Brackets, quotes and the punctuation around a value are no part of it, nor is a value already kept back.
  const hold = (from: number, to: number) => {
    while (from < to && /[\s.,;:)("'[<{|]/.test(t[from])) from++;
    while (to > from && /[\s.,;:)\]"'!?>}|]/.test(t[to - 1])) to--;
    if (from < to) spans.push([from, to]);
  };
  const each = (re: RegExp, found: (from: number, to: number, m: RegExpExecArray) => void) => {
    for (const m of t.matchAll(re)) {
      const groups = m.slice(1).filter((g) => g !== undefined);
      const value = groups.length ? groups[groups.length - 1] : m[0];
      const from = m.index + groups.slice(0, -1).join('').length;
      found(from, from + value.length, m);
    }
  };
  for (const re of [ibanRegex(), ...VALUES, ...(line ? VALUES_ON_A_LINE : []), ...knownPatterns(known)]) each(re, hold);
  const blank: Span[] = []; // letters of a postcode: no name in front of the town

  if (!answer) {
    for (const re of [...GIVEN_AWAY, ...(line ? GIVEN_AWAY_ON_A_LINE : [])]) each(re, hold);

    // Names behind a word that says so
    const nameFrom = (from: number, start = from) => { const end = nameEnd(t, from); if (end > from) hold(start, end); };
    for (const m of t.matchAll(WORD)) {
      const to = m.index + m[0].length;
      if (TITLES.has(m[0].toLowerCase())) nameFrom(to + here(/[.:/]? ?/y, t, to)![0].length);
    }
    for (const re of [ON_BEHALF, DELIVERED]) for (const m of t.matchAll(re)) nameFrom(m.index + m[0].length);
    for (const m of t.matchAll(ARABIC_TITLE)) {
      const from = m.index + m[0].length;
      const name = here(ARABIC_NAME, t, from);
      if (name) hold(from, from + name[0].length);
    }
    // Up to the next comma, and over it while no everyday word and no other label follows: "Naam: Jansen, Lisa".
    const labelled = (from: number) => {
      let to = from + here(/[^,;|·]*/y, t, from)![0].length;
      for (;;) {
        const next = here(/, ?([A-Za-z][^,;|·]*)/y, t, to);
        if (!next || /[:=]/.test(next[1]) || listed(/^[A-Za-z]+/.exec(next[1])![0].toLowerCase())) break;
        to += next[0].length;
      }
      hold(from, to);
    };
    for (const re of [LABELLED, ...(line ? [ENGRAVED] : [])]) for (const m of t.matchAll(re)) labelled(m.index + m[0].length);
    for (const m of t.matchAll(LABELLED_LOOSELY)) {
      const from = m.index + m[0].length;
      const w = here(NAME_WORD, t, from)?.[0];
      if (w && !listed(w.toLowerCase())) labelled(from);
    }
    // Initials: "S. de Boer", "j. de vries", "J Jansen", "l i s a"; not "i.v.m. de verhuizing"
    for (const m of t.matchAll(/(^|[^A-Za-z.])((?:[A-Za-z]\. ?){1,5})/g)) {
      const start = m.index + m[1].length;
      const from = m.index + m[0].length;
      const letters = m[2].replace(/[^A-Za-z]/g, '');
      const capitals = letters === letters.toUpperCase();
      const nextCapital = /[A-Z]/.test(t[from] ?? '');
      if (ABBREVIATIONS.has(letters.toLowerCase()) && !(capitals && nextCapital)) continue;
      const particle = PARTICLES.has(here(NAME_WORD, t, from)?.[0].toLowerCase() ?? '');
      if (line && !particle && !(capitals && nextCapital)) continue; // "h. melk": the till shortens words
      nameFrom(from, start);
      if (!line && letters.length > 1 && !ABBREVIATIONS.has(letters.toLowerCase())) hold(start, from);
    }
    if (!line) for (const m of t.matchAll(/(^|[^A-Za-z'./])((?:[A-Za-z] ){1,5})(?=[A-Za-z])/g)) {
      const from = m.index + m[0].length;
      const next = here(NAME_WORD, t, from)?.[0] ?? '';
      const capital = /^[A-Z]/.test(m[2]);
      if (m[2].length === 2 && (capital ? !/^[A-Z]/.test(next) && !PARTICLES.has(next.toLowerCase()) : /[aiunx]/.test(m[2]))) continue; // "a", "u", "2 x"
      nameFrom(from, m.index + m[1].length);
    }

    // Addresses. The words in front that belong to the street: "Lange Kerkstraat", "burgemeester van den Bergstraat"
    const streetFrom = (from: number, anyWord = false): number => {
      let start = from;
      for (let n = 0, at = from; n < 4; n++) {
        const w = /([A-Za-z][A-Za-z.'-]*) $/.exec(t.slice(Math.max(0, at - 40), at))?.[1];
        const low = w?.toLowerCase().replace(/\.$/, '');
        if (!w || low === undefined) break;
        const particle = PARTICLES.has(low);
        if (!particle && !STREET_WORDS.has(low) && (listed(low) || !(/^[A-Z]/.test(w) || (anyWord && n === 0)))) break;
        at -= w.length + 1;
        if (!particle) start = at;
      }
      return start;
    };
    // The town behind it: one word in small letters, more with a capital ("Den Haag", "Bergen op Zoom").
    const town = (start: number, to: number) => {
      const from = to + here(/,? ?/y, t, to)![0].length;
      if (from === to) return;
      let end = from;
      let open = true; // a word of the name must still come
      for (let at = from, n = 0; n < 6; n++) {
        const w = here(NAME_WORD, t, at)?.[0];
        const low = w?.toLowerCase();
        if (!w || low === undefined) break;
        const between = PARTICLES.has(low) || (n === 0 ? low === 'in' : low === 'aan' || low === 'op' || low === 'bij');
        if (!between && (listed(low) || !(open || /^[A-Z]/.test(w)))) break;
        at += w.length;
        if (!between) end = at;
        open = between || STREET_WORDS.has(low);
        if (t[at] !== ' ') break;
        at++;
      }
      if (end === from) return;
      if (/[a-z]/.test(t[from])) hold(start, end);
      else hold(from, end);
    };
    each(STREET, (from, to) => { const start = streetFrom(from); hold(start, to); town(start, to); });
    each(STREET_APART, (from, to) => { const start = streetFrom(from, true); if (start < from) { hold(start, to); town(start, to); } });
    for (const m of t.matchAll(POST)) {
      const from = m.index + m[1].length;
      const to = m.index + m[0].length;
      const low = m[3].toLowerCase();
      const capitals = m[3] === m[3].toUpperCase();
      const measure = UNITS.has(low);
      if (!capitals) {
        if (measure) continue;
        // "2026 te betalen", "1250 op rekening": an ordinary word, unless a town may follow a number that is no year
        const next = here(/,? ?([A-Za-z]+)/y, t, to)?.[1].toLowerCase();
        if (listed(low) && (/^(?:19|20)/.test(m[2]) || !next || listed(next))) continue;
      }
      blank.push([from, to]);
      const house = measure ? null : HOUSE_BEFORE.exec(t.slice(Math.max(0, from - 60), from));
      const street = house && !listed(house[1].toLowerCase()) ? streetFrom(from - (house[0].length - house[0].indexOf(house[1]))) : measure ? from : streetFrom(from); // "Amsterdam 1012 AB"
      hold(street, to);
      if (!measure || /^,? ?[A-Z][a-z]/.test(t.slice(to))) town(street, to);
    }

    // A code in groups without digits: "Voucher: XKQF PLMW"
    if (line) each(SECRET, (from, to) => { let end = to; for (let more = here(/ [A-Z\d][A-Z\d-]+(?= |$)/y, t, end); more; more = here(/ [A-Z\d][A-Z\d-]+(?= |$)/y, t, end)) end += more[0].length; hold(from, end); });
    // A payment request names the account holder right in front of the account: "…, S. de Boer, NL12…".
    else for (const m of t.matchAll(ibanRegex())) {
      const field = /, *([^,|]{1,60}?) *, *(?:IBAN:? *)?$/i.exec(t.slice(Math.max(0, m.index - 80), m.index));
      if (field) { const from = m.index - field[0].length + field[0].indexOf(field[1], 1); hold(from, from + field[1].length); }
    }
  }

  // Word by word: a digit, a link, a strange letter.
  const pattern = Math.min(Infinity, ...spans.map(([from]) => from)); // where the first private value the patterns found begins
  let opens = 0;
  let leading = true;
  let before = false; // the chunk before was a number that is kept back
  for (const m of t.matchAll(/[^ ]+/g)) {
    const c = m[0];
    const digit = /\d/.test(c);
    const kept: boolean = STRANGE.test(c) || LINK.test(c) || (line ? DOTTED_PATH.test(c) || (kind === 'order_line' && DOTTED.test(c)) || (digit && (!QUANTITY.test(c) || (before && /^\d{1,3}[.,;]?$/.test(c)))) : digit || DOTTED.test(c));
    if (kept) {
      hold(m.index, m.index + c.length);
      blank.push([m.index, m.index + c.length]);
    }
    before = kept && digit;
    if (leading) {
      if (LEAD.test(c)) opens = m.index + c.length;
      else { leading = false; if (kept) opens = -1; }
    }
  }
  if (!line) {
    let rest = '';
    for (const [from, to] of union(blank)) rest += t.slice(rest.length, from) + '|'.repeat(to - from);
    rest += t.slice(rest.length);
    spans.push(...nameSpans(rest, { opens, pattern, mixed: MIXED.test(t), bank: kind === 'tx_text', answer }));
  }
  return union(spans);
}

/** In order, none touching another. */
function union(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [from, to] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** The text with "|" for every span; `at[i]` is where character i of it stands in `t`. */
function without(t: string, spans: readonly Span[]): { left: string; at: number[] } {
  const at: number[] = [];
  let left = '';
  let done = 0;
  const keep = (to: number) => { for (; done < to; done++) { at.push(done); left += t[done]; } };
  for (const [from, to] of spans) {
    keep(from);
    at.push(from);
    left += '|';
    done = to;
  }
  keep(t.length);
  at.push(t.length);
  return { left, at };
}

/** Whether a masked text (with "|" for its values) has a word to translate: "op |" and "mevr. |" have none. */
const says = (left: string): boolean =>
  Array.from(left.matchAll(WORD)).some((m) => m[0].length >= 3 && !PARTICLES.has(m[0].toLowerCase()) && !(TITLES.has(m[0].toLowerCase()) && here(/[.:/]? ?\|/y, left, m.index + m[0].length)));

/** A masked text as the rules read it. */
const bared = (source: string): string => fold(tidy(source.replace(/⟦\d{1,3}⟧/g, '|')));

export interface Prepared {
  /** The text with a placeholder for every private stretch; also the key of the stored translation. */
  source: string;
  /** What the placeholders stand for, in order. They stay on the phone. */
  tokens: string[];
  /** Whether there is something to translate, and it is not too long. */
  sendable: boolean;
  /**
   * Whether every word that is left is in the word lists. A payment to a private person may be sent only then: a name
   * nothing gives away ("alimentatie lisa") is in no list.
   */
  listed: boolean;
}

/**
 * A received text ready to send. `known`: the names of the household; for a bank row also its counterparty. Whole names:
 * this splits them.
 */
export function prepare(kind: TextKind, raw: string, known: readonly string[] = []): Prepared {
  const all = tidy(raw);
  const text = all.slice(0, MAX_RAW);
  const t = fold(text);
  let spans: Span[] = [];
  let calm = false;
  for (let round = 0; round < MAX_ROUNDS && !calm; round++) {
    const { left, at } = without(t, spans);
    const more = privateSpans(kind, left, known);
    calm = more.length === 0;
    spans = union([...spans, ...more.map(([from, to]): Span => [at[from], at[to]])]);
  }
  const tokens = spans.map(([from, to]) => text.slice(from, to));
  let source = '';
  let done = 0;
  spans.forEach(([from, to], i) => { source += `${text.slice(done, from)}⟦${i + 1}⟧`; done = to; });
  source += text.slice(done);
  const { left } = without(t, spans);
  const words = Array.from(left.matchAll(WORD), (m) => ({ low: m[0].toLowerCase(), to: m.index + m[0].length }));
  return {
    source,
    tokens,
    sendable: calm && all.length <= MAX_RAW && worthSending(source),
    listed: words.every((w) => listed(w.low) || titleAt(left, w.to, w.low)),
  };
}

/** Whether a masked text has something to translate and is not too long. */
export const worthSending = (source: string): boolean => source.length <= MAX_SENT && says(bared(source));

/**
 * The second check, on a text right before a request, whatever `prepare` did: true means do not send. It masks the text
 * once more, and anything it still finds is a leak. All three arguments are needed: without the names and the kind it
 * would see less than the first check did.
 */
export const leaks = (source: string, known: readonly string[], kind: TextKind): boolean => privateSpans(kind, bared(source), known).length > 0;

/**
 * The same for a translation that came back and goes on to the next receiver. Its words are the translator's, so a first
 * word, capitals throughout or a word behind a title say nothing here; a name it gave a capital does ("Payment to Lisa").
 */
export const answerLeaks = (answer: string, known: readonly string[], kind: TextKind): boolean => privateSpans(kind, bared(answer), known, true).length > 0;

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
const numbers = (s: string): string[] => fold(s.replace(PLACEHOLDER, ' ')).match(/\d+/g) ?? [];
/**
 * A returned text (Google's or the model's) with its placeholders in our notation, or null when one was lost, repeated,
 * changed or made up, or when it has a number the text did not have: it would show something that was not received. The
 * placeholders may stand in another order, because word order differs; so two of them can change places unseen, and the
 * original under a translation is what protects there.
 */
export function settle(out: string, source: string): string | null {
  let t = out.replace(INVISIBLE, '').replace(/⟦\s*([0-9\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]{1,3})\s*⟧/g, (_m, n: string) => `⟦${Number(fold(n))}⟧`);
  if (!TOUCHING.test(source)) t = t.replace(/([0-9A-Za-zÀ-ɏ⟧])(?=⟦)/g, '$1 ').replace(/⟧(?=[0-9A-Za-zÀ-ɏ])/g, '⟧ '); // the space next to a span is easily lost
  t = t.replace(/\s+/g, ' ').trim();
  if (!t || placeholders(t).sort().join() !== placeholders(source).sort().join() || /[⟦⟧]/.test(t.replace(PLACEHOLDER, ''))) return null;
  const had = new Set(numbers(source));
  return numbers(t).every((n) => had.has(n)) ? t : null;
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
  for (const [value, numbered] of [...byValue].sort((a, b) => b[0].length - a[0].length)) {
    let out = '';
    let at = 0;
    let used = 0;
    for (let i = s.indexOf(value); i !== -1; i = s.indexOf(value, i + value.length)) {
      if (LETTER_OR_DIGIT.test(s[i - 1] ?? ' ') || LETTER_OR_DIGIT.test(s[i + value.length] ?? ' ')) continue;
      out += `${s.slice(at, i)}⟦${numbered[Math.min(used++, numbered.length - 1)]}⟧`; // equal values: one placeholder each, the last one again
      at = i + value.length;
    }
    s = out + s.slice(at);
  }
  return s;
}

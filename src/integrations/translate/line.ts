import { ENGLISH_STREET, ARABIC_STREET, LANE_OF, postcodes, STREET, STREET_ALONE, STREET_APART } from './places';
import { AR, arabic, END, here, START } from './text';
import { listed, TITLES } from './words';

// Whether an order or receipt line says something about a person or a place (ruling S-12). Such a line is not sent at all,
// so nobody has to find out where a name ends: one sign is enough, and a product that only looks like it ("Dr. Oetker")
// stays as received. What this cannot see is a name nothing marks: "Mok Lisa".

const words = (...lists: string[]) => lists.join('|');
/** Something behind a word: a letter, a number, or a value that was taken out. */
const BEHIND = `(?=[^A-Za-z\\d${AR}|]*[A-Za-z\\d${AR}|])`;

/** Words with a name, an address or a text for somebody behind them, whatever stands between: "Reizigers (2): …". */
const LABEL = new RegExp(`${START}(?:${words(
  'naam[a-z]*', '[a-z]*(?:naam|namen|name|names)', 'initia(?:al|len|l|ls)', 'voorletters?',
  'adres[a-z]*', '[a-z]*(?:adres|adressen|address|addresses)', 'postcode', 'woonplaats', 'plaats', 'locatie', 'location', 'filiaal', 'filialen', 'vestiging(?:en)?', '(?:afhaal|aflever|pakket|service)punt(?:en)?',
  'reizigers?', 'passagiers?', 'passengers?', 'travell?ers?', 'deelnemers?', 'deelneemsters?', 'participants?', 'inzittenden?', 'gasten', 'guests',
  'fam(?:ilie)?', 'family', 'erven', 'attn', 't\\.?n\\.?v', 't\\.?a\\.?v', 't\\.?b\\.?v', 'c\\/o', 'p\\/a', 'namens', 'on behalf of', 'in opdracht van', 'ter attentie van', 'voor rekening van', 'ten behoeve van',
  'bezorging(?:en)?', 'bezorgd', 'bezorgen', 'levering(?:en)?', 'geleverd', 'leveren', 'aflevering', 'afgeleverd', 'verzonden', 'verzenden', 'verstuurd', 'opgestuurd', 'afhalen', 'afgehaald', 'ophalen', 'opgehaald', 'shipped', 'delivered', 'deliver',
  '(?:verzending(?:en)?|shipping|delivery)(?! (?:kosten|costs?|fees?|charges?)(?![A-Za-z]))',
  '(?:geholpen|bediend|besteld|verkocht|betaald|gekocht|served|helped|ordered|sold|paid|billed|bought) (?:door|bij|voor|aan|by|to|for)',
  '[a-z]*(?:gravure|gravering|graveren|gegraveerd|engraving|engraved|tekst|text|opschrift|opdruk|bedrukking|bedrukt|boodschap|message|geborduurd|borduring|borduren|embroidered|embroidery)', '(?:ge)?personali[sz](?:atie|ation|ed|eerd|eren)',
)})\\.?${END}${BEHIND}`, 'i');
/** Never in a product. */
const COURTESY = new RegExp(`${START}(?:dhr|de[nr]? heer|mevr|mevrouw|mw|mej|mrs)${END}`, 'i');
/** Words that name somebody only with a colon behind them. */
const WITH_COLON = new RegExp(`${START}(?:aan|van|voor|door|bij|met|to|from|for|by|with|lid|leden|members?|contact|persoon|personen|afzenders?|senders?|cashier|bezoekers?|spelers?|gebruikers?|genodigden?|boeker|visitors?|players?|users?|school|stad|city|town)(?: ?\\(?\\d{1,2}\\)?)? ?[:=]${BEHIND}`, 'i');
/** A title, a relation or a role: a person when a colon, a number or a capital follows, and any word in a line without capitals. */
const ROLE = new RegExp(`${START}(?:(?:${[...TITLES].join('|')})(?:'?s|en)?|kinderen|children)${END}`, 'gi');
const TOLD = new RegExp(`[^A-Za-z\\d${AR}|]{0,4}[A-Z\\d${AR}|]|[^A-Za-z\\d${AR}|]{0,3}[:=]`, 'y');
/** "JANSEN/LISA MRS", "JANSEN/LISAMR"; without the title on a line about a flight. */
const AIRLINE = /(^|[^A-Za-z])[A-Z]{2,}\/[A-Z]{2,}(?: [A-Z]+)*? ?(?:MRS?|MS|MISS|MSTR|CHD|INF|DR|PROF)(?![A-Za-z])/;
const FLIGHT = /(^|[^A-Za-z])(?:vlucht|vliegticket|flight|boarding)/i;
const SLASH = /[A-Z]{2,}\/[A-Z]{2,}/;
/** "J. Jansen", "J.P. de Vries". Two small letters are how a till shortens words: "h. melk". */
const INITIALS = /(^|[^A-Za-z.])(?:(?:[A-Z]\. ?){1,5}[A-Z]|(?:[A-Za-z]\. ?){1,5}(?:van|von|de|den|der|het|ter|ten|el|al) )/;
/** "j. jansen"; not the letters a till puts in front of a word: "z. suiker", "1 l. melk". */
const SMALL_INITIAL = /(^|[^A-Za-z.\d])[a-fijknoq-uwy]\. ?[a-z]{3}/;
/** "Jansen, L." */
const BEHIND_NAME = /(^|[^A-Za-z'-])[A-Z][A-Za-z'-]+, ?[A-Z]\.(?![A-Za-z])/;
/** "J Jansen", "J de Vries"; not a size, a type or a vitamin. */
const LETTER = /(^|[^A-Za-z\d'.&-])[A-Z] (?!SHIRT|Shirt|HALS|Hals)(?=[A-Z][A-Za-z]|(?:van|von|de|den|der|ter|ten|el|al) )/g;
const NO_INITIAL = /(?:^|[^A-Za-z\d])(?:maat|size|type|usb|vitamine?|klasse?|class|model|cup|plan|groep|serie|series|\d+):?$/i;
/** "van der Berg", "v.d. Berg", "vd Berg", "v. Dijk", "Van de Berg". */
const VAN = [new RegExp(`${START}(?:(?:van|von) (?:der|den|'t)|v(?:\\.|\\/)? ?d[rn]?\\.?) [A-Za-z]`, 'i'), /(^|[^A-Za-z])(?:v\. ?|(?:Van|Von) (?:de|het) )[A-Z][a-z]/, /(^|[^A-Za-z])'s-[A-Z]/];
const ABROAD = [new RegExp(`(^|[^\\d])\\d{1,5},? (?:rue|avenue|boulevard|calle|rua) [A-Za-z]`, 'i'), /(^|[^A-Za-z])ul\. ?[A-Z]/i, /(^|\D)\d{2}-\d{3},? [A-Z][a-z]/];
const ARABIC_LABEL = new RegExp(`(^|[^${AR}])[وفبكل]{0,2}(?:ا?ل)?(?:${arabic('اسم عنوان مستلم')})(?![${AR}])${BEHIND}`);
/** A title in Arabic script, with "and", "to" or the article glued to it, and the space in front of the name. */
export const ARABIC_TITLE = new RegExp(`(^|[^${AR}])(?:[وفبكل]{0,2}(?:ا?ل)?(?:${arabic('سيد سيده استاذ استاذه دكتور دكتوره انسه حاج حاجه مهندس مهندسه شيخ شيخه مدام مستر ميس كابتن ابو ام عم عمه خال خاله والد والده اخ اخت ابن بنت')})|${arabic('باسم')}|[دام](?=[./]))(?:[./] ?| )`, 'g');
/** Endings of a product that read like a street: "ThinkPad 14", "Muurverf 5 L". */
const NO_STREET = /(?:think|touch|track|note|launch|mouse|muis|game|key)pad|verf/gi;

/** `t`: the folded line (text.ts). */
export function namesSomebody(t: string): boolean {
  if ([LABEL, COURTESY, WITH_COLON, AIRLINE, INITIALS, SMALL_INITIAL, BEHIND_NAME, ARABIC_LABEL, ...VAN, ...ABROAD].some((re) => re.test(t))) return true;
  if (FLIGHT.test(t) && SLASH.test(t)) return true;
  const small = !/[A-Z]/.test(t);
  if (Array.from(t.matchAll(ROLE)).some((m) => here(TOLD, t, m.index + m[0].length) || (small && here(/[^A-Za-z]{1,3}[a-z]/y, t, m.index + m[0].length)))) return true;
  if (Array.from(t.matchAll(LETTER)).some((m) => !NO_INITIAL.test(t.slice(Math.max(0, m.index - 12), m.index)))) return true;
  if (t.search(ARABIC_TITLE) >= 0) return true;
  if (postcodes(t, listed).some((p) => !p.measure || /^,? ?[A-Z][a-z]/.test(t.slice(p.to, p.to + 4)))) return true;
  const streets = t.replace(NO_STREET, '');
  return [STREET, STREET_APART, STREET_ALONE, LANE_OF, ENGLISH_STREET, ARABIC_STREET].some((re) => streets.search(re) >= 0);
}

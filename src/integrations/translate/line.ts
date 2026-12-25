import { ENGLISH_STREET, ARABIC_STREET, LANE_OF, postcodes, STREET, STREET_ALONE, STREET_APART } from './places';
import { inProductLists } from './products';
import { AR, arabic, END, foreign, here, runs, START, wordsOf, type Span } from './text';
import { listed, MIDDLE, PARTICLES, PERSON_LABELS, HONORIFICS, JOINERS, PRODUCT_ROLES, RELATIONS } from './words';

// What an order or receipt line says about a person or a place, in two halves.
//   - `namesSomebody` (S-12, S-22): signs that somebody or some place is meant. One is enough, and the line is not sent at
//     all, so nobody has to find out where a name ends. A product that only looks like it ("Dr. Oetker") stays as received.
//   - `strangeWords` (S-21): on a line with small letters every other word with a capital is held back when no list has it.
//     A name needs no sign there, and a brand comes back as it was printed. A word with a letter Dutch does not use is held
//     on any line, in any case (S-31).
// What this cannot see: a name in small letters without a sign ("mok lisa"), the first word of a line, and a name on a line
// in capitals without a sign ("MOK LISA").

// ─── Signs ───

const words = (...lists: string[]) => lists.join('|');
/** Something behind a word: a letter, a number, or a value that was taken out. */
const BEHIND = `(?=[^A-Za-z\\d${AR}|]*[A-Za-z\\d${AR}|])`;

/** Words with a name, an address or a text for somebody behind them, whatever stands between: "Bezorgadres (2) …". */
const LABEL = new RegExp(`${START}(?:${words(
  'naam[a-z]*', '[a-z]*(?:naam|namen|name|names)', 'initia(?:al|len|l|ls)', 'voorletters?',
  'adres[a-z]*', '[a-z]*(?:adres|adressen|address|addresses)', 'postcode', 'woonplaats', 'plaats', 'locatie', 'location', 'filiaal', 'filialen', 'vestiging(?:en)?', '(?:afhaal|aflever|pakket|service)punt(?:en)?',
  'gasten', 'guests', 'family', 'erven', 't\\.?n\\.?v', 't\\.?a\\.?v', 't\\.?b\\.?v', 'c\\/o', 'p\\/a', 'namens', 'on behalf of', 'in opdracht van', 'voor rekening van', 'ten behoeve van',
  'bezorging(?:en)?', 'bezorg(?:d|en)', 'levering(?:en)?', 'geleverd', 'leveren', 'aflevering', 'afgeleverd', 'verzonden', 'verzenden', 'verstuurd', 'opgestuurd', 'afhalen', 'afgehaald', 'ophalen', 'opgehaald', 'shipped', 'delivered', 'deliver',
  '(?:verzending(?:en)?|shipping|delivery)(?! (?:kosten|costs?|fees?|charges?)(?![A-Za-z]))',
  '(?:geholpen|bediend|besteld|verkocht|betaald|gekocht|served|helped|ordered|sold|paid|billed|bought) (?:door|bij|voor|aan|by|to|for)',
  '[a-z]*(?:gravure|gravering|graveren|gegraveerd|engraving|engraved|tekst|text|opschrift|opdruk|bedrukking|bedrukt|boodschap|message|geborduurd|borduring|borduren|embroidered|embroidery)', '(?:ge)?personali[sz](?:atie|ation|ed|eerd|eren)',
)})\\.?${END}${BEHIND}`, 'i');
/** A person or a flight is meant wherever one of these stands: "Treinkaart … (reiziger)". */
const ANYWHERE = new RegExp(`${START}(?:${words(...PERSON_LABELS)}|kaarthouder|cardholder|rekeninghouder|overledene|attentie|inzittende|dhr|mevr|mevrouw|mw|mej|mrs|vlucht|vluchtnummer|vliegticket|flight|boarding)(?:s|n|en)?${END}`, 'i');
/** A real title or a relation, not as "oma's": any word behind it is a name. */
const TITLE = new RegExp(`${START}(?:${words(...HONORIFICS, ...RELATIONS)})(?!'s)(?:s|en)?${END}`, 'gi');
/** The roles that are products too: a person when a number follows, or any word on a line in one case only. */
const ROLE = new RegExp(`${START}(?:(?:${words(...PRODUCT_ROLES)})(?:s|en)?|kinderen|children)${END}`, 'gi');
const A_WORD = new RegExp(`[^A-Za-z\\d${AR}|]{1,4}[A-Za-z\\d${AR}|]`, 'y');
const A_NUMBER = new RegExp(`[^A-Za-z\\d${AR}|]{1,4}\\d`, 'y');
/** What may stand in front of a colon. Every other label may be one of a person. */
const THINGS = new Set('maat kleur inhoud gewicht aantal set model type soort smaak materiaal prijs code nummer size color colour'.split(' '));
function labelled(t: string): boolean {
  for (const m of t.matchAll(/(\d) ?: ?(?=\d)|:/g)) {
    if (m[1] !== undefined) continue; // "10:30"
    const before = t.slice(Math.max(0, m.index - 30), m.index).replace(/ ?\(?[\d|]{0,3}\)? ?$/, '');
    if (!THINGS.has(/[A-Za-z]+$/.exec(before)?.[0].toLowerCase() ?? '')) return true;
  }
  return false;
}
/** "j. jansen", "j. de vries"; not the letters a till puts in front of a word: "z. suiker", "1 l. melk". */
const SMALL_INITIAL = /(^|[^A-Za-z.\d])(?:[a-fijknoq-uwy]\. ?[a-z]{3}|(?:[a-z]\. ?){1,5}(?:van|von|de|den|der|het|ter|ten|el|al) )/;
/** "van der berg", "v.d. berg", "vd berg". */
const VAN_DER = new RegExp(`${START}(?:(?:van|von) (?:der|den|'t)|v(?:\\.|\\/)? ?d[rn]?\\.?) [A-Za-z]`, 'i');
/** Streets of other countries and a PO box. */
const ABROAD = [new RegExp(`(^|[^\\d])\\d{1,5},? (?:rue|avenue|boulevard|calle|rua) [A-Za-z]`, 'i'), /(^|[^A-Za-z])(?:ul\. ?[A-Z]|(?:via|viale|aleja|aleje) (?:[A-Z'.-]+ ){1,3}\d|(?:postbus|po box) ?\d)/i, /[A-Za-z] (?:caddesi|cad\.|sokak|sokagi)(?![A-Za-z])/i];
const ARABIC_LABEL = new RegExp(`(^|[^${AR}])[وفبكل]{0,2}(?:ا?ل)?(?:${arabic('اسم عنوان مستلم')})(?![${AR}])${BEHIND}`);
/** A title in Arabic script, with "and", "to" or the article glued to it, and the space in front of the name. */
export const ARABIC_TITLE = new RegExp(`(^|[^${AR}])(?:[وفبكل]{0,2}(?:ا?ل)?(?:${arabic('سيد سيده استاذ استاذه دكتور دكتوره انسه حاج حاجه مهندس مهندسه شيخ شيخه مدام مستر ميس كابتن ابو ام عم عمه خال خاله والد والده اخ اخت ابن بنت')})|${arabic('باسم')}|[دام](?=[./]))(?:[./] ?| )`, 'g');
/** Endings of a product that read like a street: "ThinkPad 14", "Muurverf 5 L". */
const NO_STREET = /(?:think|touch|track|note|launch|mouse|muis|game|key)pad|verf/gi;

// Only on a line without small letters: on any other the capitals show the name themselves.
/** "JANSEN/LISA MR", "JANSEN/LISAMR". */
const AIRLINE = /(^|[^A-Z])[A-Z]{2,}\/[A-Z]{2,}(?: [A-Z]+)*? ?(?:MR|MS|MISS|MSTR|CHD|INF|DR|PROF)(?![A-Z])/;
/** "J. JANSEN", "J.P. DE VRIES", "JANSEN, L.". */
const INITIALS = /(^|[^A-Z.])(?:[A-Z]\. ?){1,5}[A-Z]{2}|(^|[^A-Z'-])[A-Z][A-Z'-]{2,},? [A-Z]\.(?![A-Z])/;
/** "J JANSEN"; not a size, a type or a vitamin. */
const LETTER = /(^|[^A-Z\d'.&-])[A-Z] (?!SHIRT|HALS)(?=[A-Z]{2})/g;
const NO_INITIAL = /(?:^|[^A-Z\d])(?:MAAT|SIZE|TYPE|USB|VITAMINE?|KLASSE?|CLASS|MODEL|CUP|PLAN|GROEP|SERIE|SERIES|\d+):?$/;

const small = (t: string) => /[a-z]{2}/.test(t);

/** `t`: the folded line (text.ts). */
export function namesSomebody(t: string): boolean {
  if ([LABEL, ANYWHERE, SMALL_INITIAL, VAN_DER, ARABIC_LABEL, ...ABROAD].some((re) => re.test(t)) || labelled(t)) return true;
  if (Array.from(t.matchAll(TITLE)).some((m) => here(A_WORD, t, m.index + m[0].length))) return true;
  const one = !small(t) || !/[A-Z]/.test(t);
  if (Array.from(t.matchAll(ROLE)).some((m) => here(one ? A_WORD : A_NUMBER, t, m.index + m[0].length))) return true;
  if (!small(t) && ([AIRLINE, INITIALS].some((re) => re.test(t)) || Array.from(t.matchAll(LETTER)).some((m) => !NO_INITIAL.test(t.slice(Math.max(0, m.index - 12), m.index))))) return true;
  if (t.search(ARABIC_TITLE) >= 0) return true;
  if (postcodes(t, listed).some((p) => !p.measure)) return true;
  const streets = t.replace(NO_STREET, '');
  return [STREET, STREET_APART, STREET_ALONE, LANE_OF, ENGLISH_STREET, ARABIC_STREET].some((re) => streets.search(re) >= 0);
}

// ─── Words with a capital ───

/**
 * The words of a line that are held back: on one with small letters every strange word with a capital, on any line a word
 * with a letter Dutch does not use. `t`: the folded line with its values blanked out; `plain`: the line itself.
 */
export function strangeWords(t: string, plain: string): Span[] {
  const mixed = small(t);
  const all = wordsOf(t, plain).filter((w) => !/\d/.test(t[w.from - 1] ?? '')); // not the "x" of "2x"
  const gap = (i: number) => t.slice(all[i].to, all[i + 1].from); // between word i and the next
  const letter = (i: number) => /^[A-Z]$/.test(all[i].s);
  const particle = (i: number) => PARTICLES.has(all[i].low) || MIDDLE.has(all[i].low);
  const strange = all.map((w, i) => foreign(w.own) || (mixed && /[A-Z]/.test(w.s) && !letter(i) && (!inProductLists(w.own.toLowerCase()) ||
    // "de Wit": behind "de" or "van" a word with a capital is a name, in a list or not
    (i > 0 && /^[A-Z]/.test(w.s) && all[i - 1].low !== 'het' && !particle(i) && particle(i - 1) && gap(i - 1) === ' '))));
  // The first word has a capital from its place. It goes with a held word right behind it: "Philips Hue lamp", "Lisa en Tom".
  if (strange[0] && !foreign(all[0].own)) {
    let j = 1;
    while (j < all.length - 1 && (particle(j) || letter(j) || JOINERS.has(all[j].low))) j++;
    const near = Array.from({ length: j }, (_v, i) => i + 1 < all.length && /^ ?[&+/,.-]? ?$/.test(gap(i))).every(Boolean);
    strange[0] = near && strange[j] === true;
  }
  return runs(all, {
    held: (i) => strange[i],
    part: (i) => particle(i) || letter(i),
    joined: (i) => gap(i) === ' ' || (letter(i) && /^\. ?$/.test(gap(i))),
    tail: (i) => letter(i) && /^,? $/.test(gap(i - 1)),
  });
}

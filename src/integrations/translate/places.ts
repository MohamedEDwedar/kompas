import { arabic, AR, END, here, MONTH, START, START_WORD } from './text';

// Streets and postcodes, in the folded text (text.ts). An agenda text holds them back with the words around them; on a line
// one of them is enough to keep the line here; in a bank text the word lists hold them, and only the postcode is read here,
// because its letters can be a word ("5461 TE"). In a pattern the last group is the street.

const STREET_KIND = 'straat|str|laan|gracht|steeg|dreef|singel|plantsoen|weg|plein|kade|dijk|hof|pad|park|erf|veld|akker|markt|strasse|strase|allee|street|road|avenue|lane|boulevard|square';
/** A house number; a year or a day is none: "kerstmarkt 2026", "supermarkt 12-09-2026". */
const HOUSE = `\\.?,? (?:(?:nr|no|nummer|huisnummer)\\.? ?)?(?!(?:19|20)\\d\\d(?!\\d)|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d|\\d{1,2} (?:${MONTH})${END})\\d{1,5}(?: ?[A-Za-z]${END})?(?: ?[-/] ?\\d{1,4}[A-Za-z]?${END})?(?: (?:bis|hs|boven|beneden)${END})?`;
export const STREET = new RegExp(`${START_WORD}(['-]*[A-Za-z][A-Za-z'-]+(?:${STREET_KIND})${HOUSE})`, 'gi');
/** "Oude Gracht 12", "Baker Street 221": the kind of street is a word of its own. */
export const STREET_APART = new RegExp(`${START_WORD}((?:straat|gracht|laan|weg|plein|markt|kade|dijk|singel|steeg|hof|park|pad|dreef|wal|haven|allee|steenweg|street|road|avenue|lane|boulevard|square)${HOUSE})`, 'gi');
/** Without a number only the endings that are nothing but a street. */
export const STREET_ALONE = new RegExp(`${START_WORD}(['-]*[A-Za-z][A-Za-z'-]+(?:straat|laan|gracht|steeg|dreef|plantsoen|strasse|strase))${END}`, 'gi');
export const LANE_OF = new RegExp(`${START}((?:laan|weg|plein|straat|kade|rue|avenue|boulevard|calle) (?:(?:van|der|de|den|het|du|la|des|op|aan) )*(?:[A-Za-z'-]+ ){1,2}\\d{1,5}[A-Za-z]?)${END}`, 'gi');
export const ENGLISH_STREET = new RegExp(`(^|[^A-Za-z\\d])(\\d{1,5}[A-Za-z]? (?:[A-Za-z.'-]+ ){1,3}(?:street|road|avenue|lane|boulevard|drive|square))${END}`, 'gi');
export const ARABIC_STREET = new RegExp(`(^|[^${AR}])((?:${arabic('شارع حي طريق ميدان')})(?: [^ ,;|]+){1,3})`, 'g');

/** Four digits and two letters. lib/pii's pattern leaves out TE, BE, AN and others, for the order numbers in a mail. */
const POST = /(^|[^A-Za-z\d])([1-9]\d{3})[ -]?([A-Za-z]{2})(?![A-Za-z\d])/g;
const UNITS = new Set(['ml', 'cl', 'dl', 'gr', 'kg', 'mg', 'gb', 'tb', 'mb', 'cm', 'mm', 'lm', 'st', 'km']);
/** The postcodes; `measure`: it reads as an amount as well ("1000 ML", "5461 ST"). `word`: whether a word is an ordinary one. */
export function postcodes(t: string, word: (low: string) => boolean): { from: number; to: number; measure: boolean }[] {
  const out: { from: number; to: number; measure: boolean }[] = [];
  for (const m of t.matchAll(POST)) {
    const to = m.index + m[0].length;
    const low = m[3].toLowerCase();
    const measure = UNITS.has(low);
    if (m[3] !== m[3].toUpperCase()) {
      if (measure) continue;
      // "2026 te betalen", "1250 op rekening": an ordinary word, unless a town may follow a number that is no year
      const next = here(/,? ?([A-Za-z]+)/y, t, to)?.[1].toLowerCase();
      if (word(low) && (/^(?:19|20)/.test(m[2]) || !next || word(next))) continue;
    }
    out.push({ from: m.index + m[1].length, to, measure });
  }
  return out;
}

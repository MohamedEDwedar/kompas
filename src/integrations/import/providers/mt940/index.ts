import { ImportError, slashFields, type IStatementImporter, type ParsedEntry, type ParsedStatement } from '../../types';

// MT940 (SWIFT customer statement), ABN AMRO's flavour: an "ABNANL2A / 940" header, :20:, :25: account, :60F: opening,
// repeated :61: entries each followed by :86: free text, :62F: closing, "-" between statements. ING's and Rabobank's
// read alike: their :25: has the currency after the IBAN, their :86: has its own codes (below). The result is the
// CAMT parser's own shape, so the import, the dedupe keys and the post-processing are shared. Pure.
// ponytail: ABN AMRO's two :86: styles, ING's /CNTP/ and Rabobank's /ORDP/ /BENM/ fields; other banks' :86: sub-field
// codes can be added here when an owner brings one.

const IBAN = /[A-Z]{2}\d{2}[A-Z0-9]{10,30}/;

function amount(s: string, line: number): number {
  const m = /^(\d+),(\d{0,2})$/.exec(s.trim());
  if (!m) throw new ImportError('malformed', `amount: line ${line}`);
  return Number(m[1]) * 100 + Number(m[2].padEnd(2, '0'));
}
const date6 = (yymmdd: string) => `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;

function mod97(s: string): number {
  let r = 0;
  for (const d of s.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))) r = (r * 10 + Number(d)) % 97;
  return r;
}
// ABN AMRO's MT940 names the account by its bare number ("121680487"); its IBAN is NLkk ABNA and the number in ten
// digits, kk the ISO 13616 check digits.
export function abnIban(account: string): string {
  const bban = `ABNA${account.padStart(10, '0')}`;
  return `NL${String(98 - mod97(`${bban}NL00`)).padStart(2, '0')}${bban}`;
}
const ibanOk = (s: string) => mod97(s.slice(4) + s.slice(0, 4)) === 1;
// ING and Rabobank write ":25:NL69INGB0123456789EUR": the currency is not part of the IBAN.
function account25(value: string): string | undefined {
  const iban = value.match(IBAN)?.[0];
  const bare = iban?.replace(/[A-Z]{3}$/, '');
  return iban && bare !== iban && !ibanOk(iban) && ibanOk(bare!) ? bare : iban;
}

// The column text's field labels ("IBAN: … BIC: … NAAM: … OMSCHRIJVING: …"); a value runs to the next label.
const LABELS = 'IBAN|BIC|NAAM|OMSCHRIJVING|KENMERK|MACHTIGING|INCASSANT|BETALINGSKENM\\.';
function labelled(text: string, label: string): string | null {
  const m = new RegExp(`\\b${label}:\\s*(.*?)\\s*(?=\\b(?:${LABELS}):|$)`, 'i').exec(text);
  return m?.[1]?.trim() || null;
}

// A :86: → the counterparty and the description. Structured lines wrap mid-word, so they join without a space;
// the column text joins its lines with one.
function field86(lines: string[]): { name: string | null; iban: string | null; description: string } {
  const joined = lines.map((l) => l.trim()).join('');
  const f = slashFields(joined);
  if (f.has('TRTP')) return { name: f.get('NAME') || null, iban: f.get('IBAN')?.match(IBAN)?.[0] ?? null, description: joined };
  // ING ("/CNTP/<IBAN>/<BIC>/<name>/<city>/", "/REMI/USTD//<text>/") and Rabobank ("/ORDP//NAME/<name>/ADDR/…" or
  // "/BENM//NAME/…", "/REMI/<text>/"): values end in a "/" before the next code. Lines wrap at 65 characters
  // mid-text, so they join as they are, a space at a wrap kept.
  const g = slashFields(lines.join(''));
  if (g.size) {
    const clean = (s?: string) => s?.replace(/^[\s/]+|[\s/]+$/g, '') || null;
    const cntp = g.get('CNTP')?.split('/') ?? [];
    const text = clean(g.get('REMI')?.replace(/^USTD\/\//, ''));
    return { name: clean(g.get('NAME')) ?? clean(cntp[2]), iban: (g.get('IBAN') ?? cntp[0])?.match(IBAN)?.[0] ?? null, description: text ?? lines.join('').trim() };
  }
  const description = lines.map((l) => l.trim()).filter(Boolean).join(' ');
  if (/^(BEA|ECOM|GEA)\s*,/i.test(description)) return { name: null, iban: null, description };
  return { name: labelled(description, 'NAAM'), iban: labelled(description, 'IBAN')?.match(IBAN)?.[0] ?? null, description };
}

// The entry date (MMDD) of a :61: next to its value date: the same year, or the one before or after across New Year.
function bookingDate(valueDate: string, mmdd: string): string {
  const y = Number(valueDate.slice(0, 4));
  const near = [y - 1, y, y + 1].map((yy) => `${yy}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`);
  const dist = (d: string) => Math.abs(Date.parse(d) - Date.parse(valueDate));
  return near.reduce((a, b) => (dist(b) < dist(a) ? b : a));
}

export function parseMt940(content: string): ParsedStatement[] {
  // Tags start a line (":61:"); a tag's value runs until the next tag line. "-" ends a statement: what follows it up
  // to the next tag (ABN AMRO's repeated "ABNANL2A / 940" header) belongs to no tag.
  const tags: { tag: string; lines: string[]; line: number }[] = []; // line: where the tag starts (errors name a line, never a value)
  let open = false;
  for (const [n, line] of content.replace(/\r/g, '').split('\n').entries()) {
    const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(line);
    if (m) {
      tags.push({ tag: m[1], lines: [m[2]], line: n + 1 });
      open = true;
    } else if (line.trim() === '-') open = false;
    else if (open && line.trim()) tags[tags.length - 1].lines.push(line);
  }
  if (!tags.some((t) => t.tag === '20')) throw new ImportError('unknown-format', 'no :20:');
  const out: ParsedStatement[] = [];
  let cur: ParsedStatement | null = null;
  for (let i = 0; i < tags.length; i++) {
    const { tag, lines, line } = tags[i];
    const value = lines.join('\n');
    if (tag === '25') {
      const bare = /^\s*(\d{9,10})\s*$/.exec(value)?.[1];
      const iban = account25(value) ?? (bare ? abnIban(bare) : undefined);
      if (!iban) throw new ImportError('malformed', `account: line ${line}`);
      cur = { iban, currency: 'EUR', namespace: 'mt940', entries: [], closingBalanceCents: null, closingBalanceDate: null };
      out.push(cur);
    } else if (tag === '61' && cur) {
      const m = /^(\d{6})(\d{4})?(R?[DC])([A-Z])?(\d+,\d{0,2})([A-Z]\w{3})?([^/\n]*)(?:\/\/([^\n]*))?/.exec(lines[0]);
      if (!m) throw new ImportError('malformed', `:61: line ${line}`);
      const valueDate = date6(m[1]);
      // D debit, C credit; RD (reversal of a debit) is money back, RC takes it away.
      const credit = m[3] === 'C' || m[3] === 'RD';
      const f = field86(tags[i + 1]?.tag === '86' ? tags[i + 1].lines : []);
      const ref = m[8]?.trim() || null;
      const entry: ParsedEntry = {
        iban: cur.iban, bookingDate: m[2] ? bookingDate(valueDate, m[2]) : valueDate, valueDate, amountCents: amount(m[5], line) * (credit ? 1 : -1), currency: cur.currency,
        // Rabobank gives the counterparty's IBAN on the :61:'s second line (its supplementary details).
        counterpartyName: f.name, counterpartyIban: f.iban ?? lines[1]?.trim().match(/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/)?.[0] ?? null, descriptionRaw: f.description, externalRef: ref && ref !== 'NONREF' ? ref : null, needsReview: false,
      };
      cur.entries.push(entry);
    } else if ((tag === '62F' || tag === '60F') && cur) {
      const m = /^([DC])(\d{6})([A-Z]{3})(\d+,\d{0,2})/.exec(value);
      if (m) {
        cur.currency = m[3];
        if (tag === '62F') {
          cur.closingBalanceCents = amount(m[4], line) * (m[1] === 'D' ? -1 : 1);
          cur.closingBalanceDate = date6(m[2]);
        }
      }
    }
  }
  return out;
}

export const importer: IStatementImporter = {
  id: 'mt940',
  descriptor: { id: 'mt940', name: 'MT940', extensions: ['sta', 'mt940', 'txt'], priority: 1 },
  sniff: (head) => /(^|\n):20:/.test(head.replace(/\r/g, '')),
  parse: parseMt940,
};

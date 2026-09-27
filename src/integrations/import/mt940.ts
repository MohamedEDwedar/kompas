import { CamtError, type ParsedEntry, type ParsedStatement } from '@/integrations/camt/parser';

// MT940 (SWIFT customer statement), ABN AMRO's flavour: :20:, :25: account, :60F: opening, repeated
// :61: entries each followed by :86: free text, :62F: closing. The result is the CAMT parser's own shape,
// so the import, the dedupe hash and the post-processing are shared. Pure.
// ponytail: ABN AMRO's /TRTP/…/NAME/…/REMI/… structure and its plain "BEA, Betaalpas …" lines; other
// banks' :86: sub-field codes can be added here when an owner brings one.

const IBAN = /[A-Z]{2}\d{2}[A-Z0-9]{10,30}/;

function amount(s: string): number {
  const m = /^(\d+),(\d{0,2})$/.exec(s.trim());
  if (!m) throw new CamtError('malformed', `amount ${s}`);
  return Number(m[1]) * 100 + Number(m[2].padEnd(2, '0'));
}
const date6 = (yymmdd: string) => `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;

// "/TRTP/SEPA Incasso/NAME/Ziggo/REMI/Factuur/IBAN/NL…" → its fields; the text itself otherwise.
function field86(text: string): { name: string | null; iban: string | null; description: string } {
  const t = text.replace(/\s*\r?\n\s*/g, '').trim();
  if (!t.startsWith('/')) return { name: null, iban: null, description: text.replace(/\s*\r?\n\s*/g, ' ').trim() };
  const f = new Map<string, string>();
  const re = /\/([A-Z]{2,5})\/([\s\S]*?)(?=\/[A-Z]{2,5}\/|$)/g;
  for (let m = re.exec(t); m; m = re.exec(t)) if (!f.has(m[1])) f.set(m[1], m[2].trim());
  const name = f.get('NAME') ?? null;
  const iban = f.get('IBAN')?.match(IBAN)?.[0] ?? null;
  // Written like ABN AMRO's CAMT text, so normalise/merchant.ts reads both the same way.
  const description = [f.get('TRTP'), iban && `IBAN: ${iban}`, name && `Naam: ${name}`, f.get('REMI') && `Omschrijving: ${f.get('REMI')}`].filter(Boolean).join(' ');
  return { name, iban, description };
}

export function parseMt940(content: string): ParsedStatement[] {
  // Tags start a line (":61:"); a tag's value runs until the next tag line.
  const tags: { tag: string; value: string }[] = [];
  for (const line of content.replace(/\r/g, '').split('\n')) {
    const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(line);
    if (m) tags.push({ tag: m[1], value: m[2] });
    else if (tags.length && line.trim() && line.trim() !== '-') tags[tags.length - 1].value += `\n${line}`;
  }
  if (!tags.some((t) => t.tag === '20')) throw new CamtError('not-camt053', 'no :20:');
  const out: ParsedStatement[] = [];
  let cur: ParsedStatement | null = null;
  for (let i = 0; i < tags.length; i++) {
    const { tag, value } = tags[i];
    if (tag === '25') {
      const iban = value.match(IBAN)?.[0];
      if (!iban) throw new CamtError('malformed', `account ${value}`);
      cur = { iban, currency: 'EUR', namespace: 'mt940', entries: [], closingBalanceCents: null, closingBalanceDate: null };
      out.push(cur);
    } else if (tag === '61' && cur) {
      const m = /^(\d{6})(\d{4})?(R?[DC])([A-Z])?(\d+,\d{0,2})([A-Z]\w{3})?([^/\n]*)(?:\/\/([^\n]*))?/.exec(value.split('\n')[0]);
      if (!m) throw new CamtError('malformed', `:61: ${value}`);
      const valueDate = date6(m[1]);
      let bookingDate = valueDate;
      if (m[2]) {
        const y = Number(valueDate.slice(0, 4)) + (m[2] < valueDate.slice(5, 7) + valueDate.slice(8, 10) && valueDate.slice(5, 7) === '12' ? 1 : 0);
        bookingDate = `${y}-${m[2].slice(0, 2)}-${m[2].slice(2, 4)}`;
      }
      // D debit, C credit; RD (reversal of a debit) is money back, RC takes it away.
      const credit = m[3] === 'C' || m[3] === 'RD';
      const cents = amount(m[5]) * (credit ? 1 : -1);
      const next = tags[i + 1]?.tag === '86' ? tags[i + 1].value : '';
      const f = field86(next);
      const ref = m[8]?.trim() || null;
      const entry: ParsedEntry = {
        iban: cur.iban, bookingDate, valueDate, amountCents: cents, currency: cur.currency, counterpartyName: f.name, counterpartyIban: f.iban,
        descriptionRaw: f.description, externalRef: ref && ref !== 'NONREF' ? ref : null, needsReview: false,
      };
      cur.entries.push(entry);
    } else if ((tag === '62F' || tag === '60F') && cur) {
      const m = /^([DC])(\d{6})([A-Z]{3})(\d+,\d{0,2})/.exec(value);
      if (m) {
        cur.currency = m[3];
        if (tag === '62F') {
          cur.closingBalanceCents = amount(m[4]) * (m[1] === 'D' ? -1 : 1);
          cur.closingBalanceDate = date6(m[2]);
        }
      }
    }
  }
  return out;
}

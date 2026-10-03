import { strFromU8 } from 'fflate';
import { CamtError, type ParsedEntry, type ParsedStatement } from '@/integrations/camt/parser';

// Dutch retail banks' CSV exports (ING, Rabobank, bunq, Revolut, Triodos, ASN Bank / de Volksbank). The layout is read
// from the header row, or for the headerless Triodos and ASN files from the first row's shape; anything else is not
// sniffed. The result is the CAMT parser's own shape. Amounts are integer cents parsed from the string, never floats.
// Pure.

type Bank = 'ing' | 'rabobank' | 'bunq' | 'revolut' | 'triodos' | 'asn';
type Row = ParsedEntry & { balance: number | null };

const bad = (detail: string) => new CamtError('malformed', detail);
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/;
const DMY = /^\d{2}-\d{2}-\d{4}$/;

// A statement file's bytes → text: UTF-8, or latin-1 (byte → char) when that is not valid UTF-8 (Rabobank's CSV).
// ponytail: latin-1, not Windows-1252: a 0x80–0x9F byte (€, curly quotes) becomes a control char; map them if one shows up.
// The bytes are checked here, not by looking for U+FFFD in the result: without a TextDecoder (Hermes), fflate's own
// decoder reads invalid UTF-8 into other characters without a replacement char.
export function decodeStatement(bytes: Uint8Array): string {
  return validUtf8(bytes) ? strFromU8(bytes) : strFromU8(bytes, true);
}
function validUtf8(b: Uint8Array): boolean {
  for (let i = 0; i < b.length; ) {
    const c = b[i++];
    const n = c < 0x80 ? 0 : c >= 0xc2 && c < 0xe0 ? 1 : c >= 0xe0 && c < 0xf0 ? 2 : c >= 0xf0 && c < 0xf5 ? 3 : -1;
    if (n < 0) return false;
    for (let k = 0; k < n; k++) if (i >= b.length || (b[i++] & 0xc0) !== 0x80) return false;
  }
  return true;
}

// RFC 4180: quoted fields, "" inside quotes, separators and newlines inside quotes, CRLF, a BOM; blank lines dropped.
export function csvRows(text: string, sep: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (t[i + 1] === '"') field += t[i++];
      else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (quoted) throw bad('unterminated quote');
  row.push(field);
  rows.push(row);
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

// '1.234,56' (dec ',') or '-1234.56' (dec '.') → cents. A thousands '.' only with a decimal comma; a sign only when signed.
function cents(s: string, dec: ',' | '.', signed = true): number {
  const re = dec === ',' ? /^([+-]?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/ : /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/;
  const m = re.exec(s.trim());
  if (!m || (m[1] && !signed)) throw bad(`amount ${s}`);
  const v = Number(m[2].replace(/\./g, '')) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] === '-' && v ? -v : v;
}

// '20260530', '2026-05-30', '2026-05-30 14:10:00' or '30-05-2026' → '2026-05-30'.
function day(s: string): string {
  const t = s.trim();
  const a = /^(\d{4})-?(\d{2})-?(\d{2})(?: \d{1,2}:\d{2}(?::\d{2})?)?$/.exec(t);
  const b = DMY.test(t) ? [t, t.slice(6), t.slice(3, 5), t.slice(0, 2)] : null;
  const [, y, mo, d] = a ?? b ?? [];
  if (!y || +mo < 1 || +mo > 12 || +d < 1 || +d > 31) throw bad(`date ${s}`);
  return `${y}-${mo}-${d}`;
}

function ownIban(s: string): string {
  const v = s.replace(/\s+/g, '').toUpperCase();
  if (!IBAN.test(v)) throw bad(`account ${s}`);
  return v;
}
const opt = (s: string) => s.trim() || null;
const joinText = (...parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join(' · ');

// Header row → a cell reader by column name: '' for a column the file does not have, a throw for a row that is too short.
function columns(header: string[]) {
  const h = header.map(norm);
  return (row: string[], name: string): string => {
    const i = h.indexOf(name);
    return i < 0 ? '' : cell(row, i);
  };
}
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const cell = (row: string[], i: number) => {
  if (i >= row.length) throw bad(`row ${row.join(',')}`);
  return row[i].trim();
};

function detect(text: string): { bank: Bank; sep: string } | null {
  const line = text.replace(/^\uFEFF/, '').split(/\r?\n/)[0];
  let first: string[];
  let sep = ',';
  try {
    const semi = csvRows(line, ';')[0] ?? [];
    const comma = csvRows(line, ',')[0] ?? [];
    if (semi.length > comma.length) sep = ';';
    first = sep === ';' ? semi : comma;
  } catch {
    return null;
  }
  const h = first.map(norm);
  const has = (...names: string[]) => names.every((n) => h.includes(n));
  if (has('datum', 'naam / omschrijving', 'rekening', 'tegenrekening', 'af bij', 'bedrag (eur)', 'mutatiesoort', 'mededelingen')) return { bank: 'ing', sep };
  if (has('iban/bban', 'munt', 'volgnr', 'datum', 'rentedatum', 'bedrag', 'tegenrekening iban/bban', 'naam tegenpartij', 'omschrijving-1')) return { bank: 'rabobank', sep };
  if (has('date', 'interest date', 'amount', 'account', 'counterparty', 'name', 'description')) return { bank: 'bunq', sep };
  if (has('type', 'product', 'started date', 'completed date', 'description', 'amount', 'fee', 'currency', 'state', 'balance')) return { bank: 'revolut', sep };
  const f = first.map((x) => x.trim());
  if (sep === ',' && DMY.test(f[0] ?? '') && /^NL\d{2}TRIO/.test(f[1] ?? '') && /^(debet|credit)$/i.test(f[3] ?? '')) return { bank: 'triodos', sep };
  if (sep === ',' && f.length >= 19 && DMY.test(f[0]) && /^NL\d{2}(ASNB|SNSB|RBRB)/.test(f[1])) return { bank: 'asn', sep };
  return null;
}

export const sniffCsv = (head: string): boolean => detect(head) != null;

export function parseCsv(content: string): ParsedStatement[] {
  const d = detect(content);
  if (!d) throw new CamtError('not-camt053', 'unknown CSV layout');
  const rows = csvRows(content, d.sep);
  return statements(d.bank, READERS[d.bank](rows));
}

// ING "(Punt)kommagescheiden": the amount is unsigned, "Af" (debit) or "Bij" (credit) gives the sign. A card payment names
// the shop in "Naam / Omschrijving"; "Mededelingen" holds the details, a value date as "Valutadatum: dd-mm-yyyy".
function ing(rows: string[][]): Row[] {
  const get = columns(rows[0]);
  return rows.slice(1).map((r) => {
    const afBij = get(r, 'af bij').toLowerCase();
    if (afBij !== 'af' && afBij !== 'bij') throw bad(`Af Bij ${afBij}`);
    const text = get(r, 'mededelingen');
    const bookingDate = day(get(r, 'datum'));
    const valuta = /Valutadatum:\s*(\d{2}-\d{2}-\d{4})/i.exec(text)?.[1];
    const saldo = get(r, 'saldo na mutatie');
    return {
      iban: ownIban(get(r, 'rekening')), bookingDate, valueDate: valuta ? day(valuta) : bookingDate,
      amountCents: cents(get(r, 'bedrag (eur)'), ',', false) * (afBij === 'af' ? -1 : 1) || 0, currency: 'EUR',
      counterpartyName: opt(get(r, 'naam / omschrijving')), counterpartyIban: opt(get(r, 'tegenrekening')),
      descriptionRaw: joinText(get(r, 'mutatiesoort'), text), externalRef: null, needsReview: false, balance: saldo ? cents(saldo, ',') : null,
    };
  });
}

// Rabobank: signed amounts with a decimal comma ("-1234,56"), Volgnr the bank's own unique number per account, the
// remittance spread over Omschrijving-1..3.
function rabobank(rows: string[][]): Row[] {
  const get = columns(rows[0]);
  return rows.slice(1).map((r) => {
    const rente = get(r, 'rentedatum');
    const saldo = get(r, 'saldo na trn');
    const volgnr = get(r, 'volgnr');
    return {
      iban: ownIban(get(r, 'iban/bban')), bookingDate: day(get(r, 'datum')), valueDate: rente ? day(rente) : day(get(r, 'datum')),
      amountCents: cents(get(r, 'bedrag'), ','), currency: get(r, 'munt') || 'EUR',
      counterpartyName: opt(get(r, 'naam tegenpartij')), counterpartyIban: opt(get(r, 'tegenrekening iban/bban')),
      descriptionRaw: ['omschrijving-1', 'omschrijving-2', 'omschrijving-3'].map((c) => get(r, c)).filter(Boolean).join(' '),
      externalRef: volgnr || null, needsReview: false, balance: saldo ? cents(saldo, ',') : null,
    };
  });
}

// bunq: signed amounts, a decimal dot or (in the semicolon export) a decimal comma, decided once for the whole file.
function bunq(rows: string[][]): Row[] {
  const get = columns(rows[0]);
  const data = rows.slice(1);
  const dec = data.length && data.every((r) => /,\d{2}$/.test(get(r, 'amount'))) ? ',' : '.';
  return data.map((r) => {
    const interest = get(r, 'interest date');
    return {
      iban: ownIban(get(r, 'account')), bookingDate: day(get(r, 'date')), valueDate: interest ? day(interest) : day(get(r, 'date')),
      amountCents: cents(get(r, 'amount'), dec), currency: 'EUR',
      counterpartyName: opt(get(r, 'name')), counterpartyIban: opt(get(r, 'counterparty')),
      descriptionRaw: get(r, 'description'), externalRef: null, needsReview: false, balance: null,
    };
  });
}

// Revolut: no IBAN in the file, so one statement per currency ("REVOLUT-EUR"); only completed rows; the fee is charged
// on top of the amount (Balance already has it taken off).
function revolut(rows: string[][]): Row[] {
  const get = columns(rows[0]);
  return rows.slice(1).filter((r) => get(r, 'state').toUpperCase() === 'COMPLETED').map((r) => {
    const currency = get(r, 'currency').toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw bad(`currency ${currency}`);
    const bookingDate = day(get(r, 'completed date'));
    const balance = get(r, 'balance');
    return {
      iban: `REVOLUT-${currency}`, bookingDate, valueDate: bookingDate,
      amountCents: cents(get(r, 'amount'), '.') - cents(get(r, 'fee') || '0', '.'), currency,
      counterpartyName: opt(get(r, 'description')), counterpartyIban: null,
      descriptionRaw: joinText(get(r, 'type'), get(r, 'description')), externalRef: null, needsReview: false, balance: balance ? cents(balance, '.') : null,
    };
  });
}

// Triodos: no header; date, own IBAN, unsigned amount "1.234,56", Debet/Credit, name, IBAN, code, description[, balance].
function triodos(rows: string[][]): Row[] {
  return rows.map((r) => {
    const dc = cell(r, 3).toLowerCase();
    if (dc !== 'debet' && dc !== 'credit') throw bad(`Debet/Credit ${dc}`);
    const bookingDate = day(cell(r, 0));
    return {
      iban: ownIban(cell(r, 1)), bookingDate, valueDate: bookingDate,
      amountCents: cents(cell(r, 2), ',', false) * (dc === 'debet' ? -1 : 1) || 0, currency: 'EUR',
      counterpartyName: opt(cell(r, 4)), counterpartyIban: opt(cell(r, 5)),
      descriptionRaw: cell(r, 7), externalRef: null, needsReview: false, balance: r[8]?.trim() ? cents(r[8], ',') : null,
    };
  });
}

// ASN Bank (de Volksbank, also SNS and RegioBank): no header, 19 columns, a decimal dot, the balance before the row, the
// description in single quotes. An unquoted comma in that description splits it over extra columns: put them back.
function asn(rows: string[][]): Row[] {
  return rows.map((raw) => {
    const r = raw.length > 19 ? [...raw.slice(0, 17), raw.slice(17, raw.length - 1).join(','), raw[raw.length - 1]] : raw;
    if (r.length !== 19) throw bad(`row ${raw.join(',')}`);
    const amountCents = cents(cell(r, 10), '.');
    const before = cell(r, 8);
    const volgnr = cell(r, 15);
    const iban = ownIban(cell(r, 1));
    return {
      iban, bookingDate: day(cell(r, 0)), valueDate: cell(r, 12) ? day(cell(r, 12)) : day(cell(r, 0)),
      amountCents, currency: cell(r, 9) || cell(r, 7) || 'EUR',
      counterpartyName: opt(cell(r, 3)), counterpartyIban: opt(cell(r, 2)),
      descriptionRaw: joinText(cell(r, 14), cell(r, 17).replace(/^'([^]*)'$/, '$1')),
      externalRef: volgnr || null, needsReview: false, balance: before ? cents(before, '.') + amountCents : null,
    };
  });
}

const READERS: Record<Bank, (rows: string[][]) => Row[]> = { ing, rabobank, bunq, revolut, triodos, asn };

// Rows → one statement per own account. The closing balance is the newest row's balance after it: the file's order
// (oldest or newest first) is read from the balance chain, else from the dates.
function statements(bank: Bank, rows: Row[]): ParsedStatement[] {
  const by = new Map<string, Row[]>();
  for (const r of rows) {
    const list = by.get(r.iban);
    if (list) list.push(r);
    else by.set(r.iban, [r]);
  }
  return [...by].map(([iban, rs]) => {
    const b = rs.filter((r) => r.balance != null);
    const asc = b.every((r, i) => i === 0 || r.balance === b[i - 1].balance! + r.amountCents);
    const desc = b.every((r, i) => i === 0 || b[i - 1].balance === r.balance! + b[i - 1].amountCents);
    const newestFirst = asc !== desc ? desc : b.length > 1 && b[0].bookingDate > b[b.length - 1].bookingDate;
    const last = b.length ? (newestFirst ? b[0] : b[b.length - 1]) : null;
    return {
      iban, currency: rs[0].currency, namespace: `csv:${bank}`, entries: rs.map(({ balance: _, ...e }) => e),
      closingBalanceCents: last?.balance ?? null, closingBalanceDate: last?.bookingDate ?? null,
    };
  });
}

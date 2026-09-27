import { XMLParser } from 'fast-xml-parser';
import { sha256Hex } from '@/lib/hash';

// CAMT.053 (bank-to-customer statement) parsing, any camt.053.001.xx namespace. Pure: no I/O, nothing
// from src/data, React or Expo. Amounts are integer cents parsed from the decimal string, never floats.

export class CamtError extends Error {
  constructor(public code: 'not-camt053' | 'malformed', detail?: string) {
    super(code + (detail ? `: ${detail}` : ''));
  }
}

export interface ParsedEntry { iban: string; bookingDate: string; valueDate: string | null; amountCents: number; currency: string; counterpartyName: string | null; counterpartyIban: string | null; descriptionRaw: string; externalRef: string | null; needsReview: boolean }
export interface ParsedStatement { iban: string; currency: string; namespace: string; entries: ParsedEntry[]; closingBalanceCents: number | null; closingBalanceDate: string | null }

// '1234.56' → 123456, '12' → 1200, '0.5' → 50; anything else (a comma, a sign, three decimals) throws.
export function amountToCents(s: string): number {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(s).trim());
  if (!m) throw new CamtError('malformed', `amount ${s}`);
  return Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
}

// The parsed XML tree is untyped by nature; entries are read defensively and validated as they are used.
type Node = { [key: string]: any };
const arr = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const txt = (x: unknown): string | null => (x == null ? null : typeof x === 'object' ? String((x as Node)['#text'] ?? '') : String(x));

export function parseCamt(xml: string): ParsedStatement[] {
  let doc: Node;
  try {
    doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', removeNSPrefix: true, parseTagValue: false }).parse(xml);
  } catch (e) {
    throw new CamtError('malformed', (e as Error).message);
  }
  // removeNSPrefix also drops the xmlns attributes (fast-xml-parser 5), so the namespace is read from the
  // Document element's own declaration in the source.
  const ns = /<(?:\w+:)?Document\b[^>]*\bxmlns(?::\w+)?="([^"]*)"/.exec(xml)?.[1] ?? '';
  const nsm = /camt\.053\.001\.(\d+)/.exec(ns);
  if (!nsm || !doc?.Document) throw new CamtError('not-camt053', ns);
  const stmts = arr<Node>(doc.Document?.BkToCstmrStmt?.Stmt);
  if (!stmts.length) throw new CamtError('malformed', 'no Stmt');
  return stmts.map((st) => {
    const iban = txt(st.Acct?.Id?.IBAN);
    if (!iban) throw new CamtError('malformed', 'no IBAN');
    const currency = txt(st.Acct?.Ccy) ?? 'EUR';
    const clbd = arr<Node>(st.Bal).find((b) => txt(b.Tp?.CdOrPrtry?.Cd) === 'CLBD');
    const entries: ParsedEntry[] = [];
    for (const n of arr<Node>(st.Ntry)) {
      const sign = txt(n.CdtDbtInd) === 'DBIT' ? -1 : 1;
      const bookingDate = txt(n.BookgDt?.Dt) ?? txt(n.BookgDt?.DtTm)?.slice(0, 10);
      if (!bookingDate) throw new CamtError('malformed', 'no BookgDt');
      const valueDate = txt(n.ValDt?.Dt);
      const externalRef = txt(n.AcctSvcrRef);
      const details = arr<Node>(n.NtryDtls).flatMap((d) => arr<Node>(d.TxDtls));
      // A batch entry whose TxDtls each carry their own amount becomes one row per TxDtls; a batch without
      // per-detail amounts stays one row, flagged for review.
      const perTx = details.length > 1 && details.every((d) => d.Amt != null);
      const rows = perTx ? details : [details[0] ?? {}];
      rows.forEach((d, i) => {
        const amt = amountToCents(txt(perTx ? d.Amt : n.Amt) ?? '');
        const p: Node = d.RltdPties ?? {};
        const party = sign < 0 ? p.Cdtr : p.Dbtr;
        const pacct = sign < 0 ? p.CdtrAcct : p.DbtrAcct;
        const ustrd = arr(d.RmtInf?.Ustrd).map(txt).filter(Boolean).join(' ');
        const descriptionRaw = [ustrd, txt(n.AddtlNtryInf)].filter(Boolean).join(' · ').trim();
        entries.push({
          iban,
          bookingDate,
          valueDate,
          amountCents: sign * amt,
          currency,
          counterpartyName: txt(party?.Nm),
          counterpartyIban: txt(pacct?.Id?.IBAN),
          descriptionRaw,
          externalRef: perTx && externalRef ? `${externalRef}#${i}` : externalRef,
          needsReview: !perTx && details.length > 1,
        });
      });
    }
    return {
      iban,
      currency,
      namespace: `camt.053.001.${nsm[1]}`,
      entries,
      closingBalanceCents: clbd ? (txt(clbd.CdtDbtInd) === 'DBIT' ? -1 : 1) * amountToCents(txt(clbd.Amt) ?? '') : null,
      closingBalanceDate: clbd ? txt(clbd.Dt?.Dt) : null,
    };
  });
}

// Stable identity across re-imports: the bank's own reference when there is one, otherwise the
// counterparty IBAN and the first 80 characters of the normalised description.
export function dedupeHash(e: ParsedEntry): string {
  const tail = e.externalRef ?? `${e.counterpartyIban ?? ''}|${e.descriptionRaw.toUpperCase().replace(/\s+/g, ' ').slice(0, 80)}`;
  return sha256Hex(`${e.iban}|${e.bookingDate}|${e.amountCents}|${tail}`);
}

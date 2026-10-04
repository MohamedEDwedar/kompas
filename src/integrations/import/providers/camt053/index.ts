import { XMLParser } from 'fast-xml-parser';
import { ImportError, amountToCents, slashFields, type IStatementImporter, type ParsedEntry, type ParsedStatement } from '../../types';

// CAMT.053 (bank-to-customer statement) parsing, any camt.053.001.xx namespace. Pure: no I/O, nothing
// from src/data, React or Expo. Amounts are integer cents parsed from the decimal string, never floats.

export class CamtError extends ImportError {}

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
  if (!nsm || !doc?.Document) throw new CamtError('unknown-format', ns);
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
        const addtl = txt(n.AddtlNtryInf) ?? '';
        const descriptionRaw = [ustrd, addtl].filter(Boolean).join(' · ').trim();
        // <Nm> is cut at 24 characters; /NAME/ is whole. Without RltdPties the structured fields name the party.
        const f = slashFields(addtl);
        const nm = txt(party?.Nm);
        const full = f.get('NAME') || null;
        const counterpartyName = full && (!nm || full.startsWith(nm.trim())) ? full : nm;
        entries.push({
          iban,
          bookingDate,
          valueDate,
          amountCents: sign * amt,
          currency,
          counterpartyName,
          counterpartyIban: txt(pacct?.Id?.IBAN) ?? (f.get('IBAN') || null),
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


export const importer: IStatementImporter = {
  id: 'camt053',
  descriptor: { id: 'camt053', name: 'CAMT.053', extensions: ['xml', 'zip'], priority: 0 },
  sniff: (head) => /camt\.053/i.test(head) || /<BkToCstmrStmt/i.test(head),
  parse: parseCamt,
};

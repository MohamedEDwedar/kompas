import fs from 'node:fs'; import path from 'node:path';
import { parseCamt } from '..';
import { amountToCents } from '../../../types';
import { statementKeys } from '@/normalise/statementKeys';
const fx = (n: string) => fs.readFileSync(path.join('tests/fixtures/camt', n), 'utf8');

test('amountToCents never uses floats', () => {
  expect(amountToCents('1234.56')).toBe(123456); expect(amountToCents('12')).toBe(1200); expect(amountToCents('0.5')).toBe(50);
  expect(() => amountToCents('1,5')).toThrow();
});
test('BEA card payment: debit negative, description from Ustrd, ref from AcctSvcrRef', () => {
  const [s] = parseCamt(fx('bea.xml'));
  expect(s.namespace).toBe('camt.053.001.02'); expect(s.iban).toBe('NL00ABNA0000001234'); expect(s.closingBalanceCents).toBe(181240);
  const e = s.entries[0];
  expect(e.amountCents).toBe(-6742); expect(e.externalRef).toBe('8H2K3L0001'); expect(e.descriptionRaw).toContain('ALBERT HEIJN 1633');
  expect(e.counterpartyName).toBeNull();
});
test('incasso: creditor name and IBAN on a debit', () => {
  const e = parseCamt(fx('incasso.xml'))[0].entries[0];
  expect(e.counterpartyName).toBe('Ziggo Services BV'); expect(e.counterpartyIban).toMatch(/^NL/);
});
test('credit: debtor is the counterparty', () => {
  const e = parseCamt(fx('overboeking-in.xml'))[0].entries[0];
  expect(e.amountCents).toBe(245000); expect(e.counterpartyName).toBe('Werkgever B.V.');
});
test('batch entry with per-TxDtls amounts → one row each', () => {
  const es = parseCamt(fx('batch.xml'))[0].entries;
  expect(es.map((e) => e.amountCents)).toEqual([-5200, -420]); expect(es.every((e) => !e.needsReview)).toBe(true);
});
test('no counterparty → description from AddtlNtryInf, not review', () => {
  const e = parseCamt(fx('no-counterparty.xml'))[0].entries[0];
  expect(e.descriptionRaw.length).toBeGreaterThan(0); expect(e.counterpartyName).toBeNull();
});
test('namespace .08 parses the same', () => { expect(parseCamt(fx('ns08.xml'))[0].entries[0].amountCents).toBe(-6742); });
test('not a camt.053 → CamtError', () => { expect(() => parseCamt('<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"/>')).toThrow('unknown-format'); });
test('the full month parses 31 entries across two IBANs', () => {
  const ss = parseCamt(fx('full-month.xml'));
  expect(ss.map((s) => s.iban)).toEqual(['NL00ABNA0000001234', 'NL00BUNQ0000009012']);
  expect(ss.flatMap((s) => s.entries)).toHaveLength(31);
});

// ABN AMRO cuts <Nm> at 24 characters; the structured AddtlNtryInf carries the whole name and, without RltdPties, the IBAN.
test('the full /NAME/ and /IBAN/ from AddtlNtryInf', () => {
  const xml = (inner: string) => `<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt><Acct><Id><IBAN>NL91ABNA0417161234</IBAN></Id></Acct><Ntry><Amt Ccy="EUR">000000000000059.49</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-07-09</Dt></BookgDt>${inner}</Ntry></Stmt></BkToCstmrStmt></Document>`;
  const cut = '<NtryDtls><TxDtls><RltdPties><Cdtr><Nm>Oost en West via Takeawa</Nm></Cdtr><CdtrAcct><Id><IBAN>NL31ABNA0494688556</IBAN></Id></CdtrAcct></RltdPties></TxDtls></NtryDtls><AddtlNtryInf>/TRTP/iDEAL/Wero/IBAN/NL31ABNA0494688556/BIC/ABNANL2A/NAME/Oost en West via Takeaway.com/REMI/123/EREF/x</AddtlNtryInf>';
  expect(parseCamt(xml(cut))[0].entries[0]).toMatchObject({ counterpartyName: 'Oost en West via Takeaway.com', counterpartyIban: 'NL31ABNA0494688556', amountCents: -5949 });
  const bare = '<AddtlNtryInf>/TRTP/SEPA OVERBOEKING/IBAN/NL83INGB0000325513/BIC/INGBNL2A/NAME/KPN - Mobiel/REMI/x</AddtlNtryInf>';
  expect(parseCamt(xml(bare))[0].entries[0]).toMatchObject({ counterpartyName: 'KPN - Mobiel', counterpartyIban: 'NL83INGB0000325513' });
});

// One identity per bank row whatever the file: the same day exported as CAMT and as MT940 imports once.
test('statementKeys: a card payment by terminal and minute; any other row by account, value day, amount and occurrence', () => {
  const e = { ...parseCamt(fx('bea.xml'))[0].entries[0], valueDate: '2026-06-01', bookingDate: '2026-06-02', descriptionRaw: 'SEPA Overboeking' };
  const card = { ...e, descriptionRaw: 'BEA, Google Pay   Lidl 109 Veghel   NR:87105686, 30.05.26/14:10   VEGHEL   KAARTNUMMER: **3308' };
  expect(statementKeys([e, { ...e, descriptionRaw: 'other' }, { ...e, amountCents: 1 }, card, card])).toEqual([
    `stmt:${e.iban}|2026-06-01|${e.amountCents}|0`, `stmt:${e.iban}|2026-06-01|${e.amountCents}|1`, `stmt:${e.iban}|2026-06-01|1|0`,
    `stmt:${e.iban}|2026-06-01|${e.amountCents}|card:87105686@2026-05-30T14:10|0`, `stmt:${e.iban}|2026-06-01|${e.amountCents}|card:87105686@2026-05-30T14:10|1`,
  ]);
});

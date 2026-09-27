import fs from 'node:fs'; import path from 'node:path';
import { parseCamt, amountToCents, dedupeHash } from '../parser';
const fx = (n: string) => fs.readFileSync(path.join(__dirname, '../../../../tests/fixtures/camt', n), 'utf8');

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
test('not a camt.053 → CamtError', () => { expect(() => parseCamt('<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"/>')).toThrow('not-camt053'); });
test('dedupe hash is stable and uses the ref when present', () => {
  const e = parseCamt(fx('bea.xml'))[0].entries[0];
  expect(dedupeHash(e)).toBe(dedupeHash({ ...e, descriptionRaw: 'changed' }));
  expect(dedupeHash({ ...e, externalRef: null })).not.toBe(dedupeHash({ ...e, externalRef: null, descriptionRaw: 'changed' }));
});
test('the full month parses 31 entries across two IBANs', () => {
  const ss = parseCamt(fx('full-month.xml'));
  expect(ss.map((s) => s.iban)).toEqual(['NL00ABNA0000001234', 'NL00BUNQ0000009012']);
  expect(ss.flatMap((s) => s.entries)).toHaveLength(31);
});

import { IMPORT_BANKS, bankOfIban } from '../../import/banks';

test("the IBAN-code table and the eight banks' step lists are exactly today's", () => {
  expect(bankOfIban('NL00ABNA0000001234')).toBe('ABN AMRO');
  expect(bankOfIban('NL00INGB0000000001')).toBe('ING');
  expect(bankOfIban('NL00RABO0000000001')).toBe('Rabobank');
  expect(bankOfIban('NL00BUNQ0000000001')).toBe('bunq');
  expect(bankOfIban('NL00REVO0000000001')).toBe('Revolut');
  expect(bankOfIban('NL00TRIO0000000001')).toBe('Triodos');
  expect(bankOfIban('NL00ASNB0000000001')).toBe('ASN Bank');
  expect(bankOfIban('NL00SNSB0000000001')).toBe('SNS');
  expect(bankOfIban('NL00RBRB0000000001')).toBe('RegioBank');
  expect(bankOfIban('NL00KNAB0000000001')).toBe('Knab');
  expect(bankOfIban('REVOLUT-EUR')).toBe('Revolut');
  expect(bankOfIban('NL00ZZZZ0000000001')).toBeNull();
  expect(Object.keys(IMPORT_BANKS)).toEqual(['abnamro', 'ing', 'rabobank', 'bunq', 'revolut', 'triodos', 'asn', 'other']);
  expect(IMPORT_BANKS).toMatchSnapshot();
});

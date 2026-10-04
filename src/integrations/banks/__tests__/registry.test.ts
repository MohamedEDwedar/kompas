import { IMPORT_BANKS, bankOfIban as importBankOfIban } from '../../import/banks';
import { aspspMatches, bankOfIban, importStepsOf, isBankId, isPinnedAspsp, primaryBankId } from '../registry';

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
  expect(importBankOfIban).toBe(bankOfIban);
  expect(Object.keys(IMPORT_BANKS)).toEqual(['abnamro', 'ing', 'rabobank', 'bunq', 'revolut', 'triodos', 'asn', 'other']);
  expect(IMPORT_BANKS).toMatchSnapshot();
});

test('lookups', () => {
  expect(primaryBankId()).toBe('abnamro');
  expect(isBankId('knab')).toBe(true);
  expect(isBankId('nope')).toBe(false);
  expect(importStepsOf('revolut')).toHaveLength(2);
  expect(importStepsOf('nope')).toEqual([]);
});

test('the ABN AMRO aggregator name matches as the old regex did', () => {
  for (const n of ['ABN AMRO', ' abnamro bank', 'ABN  AMRO Bank N.V.']) expect(aspspMatches('abnamro', n)).toBe(true);
  for (const n of ['ING', 'Rabo ABN AMRO']) expect(aspspMatches('abnamro', n)).toBe(false);
  expect(isPinnedAspsp('ABN AMRO')).toBe(true);
  expect(isPinnedAspsp('bunq')).toBe(false);
});

test('duplicate ids and IBAN codes are refused', () => {
  const dup = (banks: object[]) => () => jest.isolateModules(() => { jest.doMock('../../../../config/banks.json', () => ({ banks })); require('../registry'); });
  expect(dup([{ id: 'a', name: 'A', importSteps: [] }, { id: 'a', name: 'B', importSteps: [] }])).toThrow(/duplicate bank id/);
  expect(dup([{ id: 'a', name: 'A', ibanCode: 'X', importSteps: [] }, { id: 'b', name: 'B', ibanCode: 'X', importSteps: [] }])).toThrow(/duplicate IBAN/);
});

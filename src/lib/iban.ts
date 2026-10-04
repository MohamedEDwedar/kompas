// One IBAN-like pattern for every privacy mask (review S5/S6): any country, upper or lower case, written solid or
// in groups of four with spaces ("NL91 ABNA 0417 1643 00"). Only the bank code may be all letters, so the plain word
// after an IBAN is not swallowed. A SEPA creditor id ("DE12ZZZ00000012345") is not an account and stays.
// Over-masking a lookalike is the safe side.
export const IBAN_SOURCE = String.raw`\b(?![A-Z]{2}\d{2}ZZZ)[A-Z]{2}\d{2}[ ]?[A-Z0-9]{4}(?:[ ]?(?=[A-Z0-9]{0,3}\d)[A-Z0-9]{4}){1,6}(?:[ ]?\d{1,3})?\b`;
/** A fresh global, case-insensitive regex (a shared /g regex keeps lastIndex between uses). */
export const ibanRegex = () => new RegExp(IBAN_SOURCE, 'gi');

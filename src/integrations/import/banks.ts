// Settings → Import: each bank's download steps, in English (the dictionaries give Dutch and Arabic through tr()). The
// same table as the prototype's IMPORT_BANKS (prototype/parts/7-js.html); the banks are Bank connect's list. The file's
// format is read from its content (./index.ts), so the bank only chooses the steps shown.
export type ImportBankId = 'abnamro' | 'ing' | 'rabobank' | 'bunq' | 'revolut' | 'triodos' | 'asn' | 'other';
export const IMPORT_SEND = 'Send the file to this phone, by e-mail or a cloud folder. A ZIP is fine.';
export const IMPORT_BANKS: Record<ImportBankId, { name: string; steps: string[] }> = {
  abnamro: { name: 'ABN AMRO', steps: ['On a computer, log in to ABN AMRO Internet Banking.', 'Go to Self-service › Download transactions.', 'Choose the account, a period of at least 3 months and the format CAMT.053 or MT940.'] },
  ing: { name: 'ING', steps: ['On a computer, log in to Mijn ING.', 'Open the account and choose Download transactions.', 'Choose a period of at least 3 months and the format CSV or MT940.'] },
  rabobank: { name: 'Rabobank', steps: ['On a computer, log in to Rabo Internet Banking.', 'Open the account and choose Download transactions.', 'Choose a period of at least 3 months and the format CSV.'] },
  bunq: { name: 'bunq', steps: ['In the bunq app, open the account.', 'Choose Statements › Export.', 'Choose CSV, MT940 or CAMT.053 and a period of at least 3 months.'] },
  revolut: { name: 'Revolut', steps: ['In the Revolut app, open the account and tap Statement.', 'Choose Excel (CSV) and a period of at least 3 months.'] },
  triodos: { name: 'Triodos', steps: ['On a computer, log in to Triodos Internet Banking.', 'Open the account and choose Download transactions.', 'Choose a period of at least 3 months and the format CSV or MT940.'] },
  asn: { name: 'ASN Bank', steps: ['On a computer, log in to Mijn ASN.', 'Open the account and choose Download transactions.', 'Choose a period of at least 3 months and the format CSV.'] },
  other: { name: 'Other bank', steps: ["Log in to your bank's internet banking.", 'Look for Download transactions or Export.', 'Choose a period of at least 3 months and the format CAMT.053 or MT940 when offered.'] },
};
export const isImportBank = (id: string): id is ImportBankId => id in IMPORT_BANKS;

// The bank behind an imported account, from its IBAN's bank code (Revolut's CSV has no IBAN: "REVOLUT-EUR").
const BY_CODE: Record<string, string> = { ABNA: 'ABN AMRO', INGB: 'ING', RABO: 'Rabobank', BUNQ: 'bunq', REVO: 'Revolut', TRIO: 'Triodos', ASNB: 'ASN Bank', SNSB: 'SNS', RBRB: 'RegioBank', KNAB: 'Knab' };
export function bankOfIban(iban: string): string | null {
  if (iban.startsWith('REVOLUT-')) return 'Revolut';
  return BY_CODE[iban.slice(4, 8)] ?? null;
}

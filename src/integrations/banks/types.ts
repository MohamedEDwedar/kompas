export interface BankInfo {
  id: string;
  name: string;
  /** The bank code inside an IBAN (NL00ABNA…), when the bank has one. */
  ibanCode?: string;
  /** A pseudo-IBAN prefix for statements that carry no IBAN (Revolut's CSV: "REVOLUT-EUR"). */
  ibanPrefix?: string;
  /** English download steps shown on Settings > Import; empty when the bank has no import page. */
  importSteps: string[];
  /** The bank's own app: its URL scheme and the Play Store page opened when nothing handles the scheme. */
  app?: { scheme: string; storeUrl: string };
  /** Listed first in the bank picker and opened by the payday banner. */
  pinFirst?: boolean;
  /** The aggregator's bank name starts with this (case and spaces ignored). */
  aspspMatch?: string;
}

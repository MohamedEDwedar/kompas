import type { BankInfo } from './types';
import config from '../../../config/banks.json';

// AGENTS.md §6: the one place that knows bank names, IBAN codes, import steps and app launch data (config/banks.json).
const list: BankInfo[] = config.banks;
const ids = new Set<string>();
const codes = new Set<string>();
for (const b of list) {
  if (ids.has(b.id)) throw new Error(`config/banks.json: duplicate bank id "${b.id}"`);
  ids.add(b.id);
  if (b.ibanCode) {
    if (codes.has(b.ibanCode)) throw new Error(`config/banks.json: duplicate IBAN code "${b.ibanCode}"`);
    codes.add(b.ibanCode);
  }
}
const pinned = list.find((b) => b.pinFirst);

export const banks = (): BankInfo[] => list;
const bankById = (id: string): BankInfo | null => list.find((b) => b.id === id) ?? null;
export const isBankId = (id: string): boolean => ids.has(id);
export const importStepsOf = (id: string): string[] => bankById(id)?.importSteps ?? [];
export const appOf = (id: string): BankInfo['app'] => bankById(id)?.app;
export const primaryBankId = (): string | null => pinned?.id ?? null;

// The bank behind an imported account, from its IBAN's bank code (Revolut's CSV has no IBAN: "REVOLUT-EUR").
export function bankOfIban(iban: string): string | null {
  const byPrefix = list.find((b) => b.ibanPrefix && iban.startsWith(b.ibanPrefix));
  if (byPrefix) return byPrefix.name;
  const code = iban.slice(4, 8);
  return list.find((b) => b.ibanCode === code)?.name ?? null;
}

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, '');
/** Does the aggregator's bank name belong to this bank (it starts with the bank's aspspMatch)? */
export const aspspMatches = (id: string, aspspName: string): boolean => {
  const m = bankById(id)?.aspspMatch;
  return !!m && squash(aspspName).startsWith(squash(m));
};
/** Is this aggregator bank the pinned one (first in the picker)? */
export const isPinnedAspsp = (aspspName: string): boolean => !!pinned && aspspMatches(pinned.id, aspspName);

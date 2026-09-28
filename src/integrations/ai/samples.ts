import { isBusinessName, stripPii } from '@/normalise/merchant';

// What a classifier (Jev or the owner's model) may see of a merchant's bank rows: its name only when it is not a
// private person's, and up to two PII-stripped descriptions. Shared by categorise and recurring (Jev everywhere).

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * An `iban:` key's display name is the bank's counterparty name: a private person's unless it carries a legal form
 * (isBusinessName). Such a name never leaves the phone — not as the Jev payee, not inside a description.
 */
export const withheldName = (key: string, name: string | null | undefined) => key.startsWith('iban:') && !!name && !isBusinessName(name);

/**
 * Up to two PII-stripped descriptions per merchant, for Jev and the model alike. A withheld name is masked
 * wherever it appears before stripPii masks the rest ("Naam: …", IBANs); then the account holder's name in front of
 * an IBAN (maskHolderBeforeIban), before the cut.
 */
export function descriptionSamples(key: string, mine: { descriptionRaw: string; displayName: string | null }[]): string[] {
  const names = [...new Set(mine.map((r) => r.displayName?.replace(/\s+/g, ' ').trim() ?? ''))].filter((n) => n.length >= 3 && withheldName(key, n));
  const mask = (d: string) => names.reduce((s, n) => s.replace(new RegExp(escapeRe(n), 'gi'), '[naam]'), d.replace(/\s+/g, ' '));
  return [...new Set(mine.map((r) => maskHolderBeforeIban(stripPii(mask(r.descriptionRaw))).slice(0, 120)))].slice(0, 2);
}

/**
 * A payment request's remittance names the account holder right before their IBAN ("Tikkie ID 0004…, Boodschappen,
 * S. de Boer, NL12…" → "…, [naam], IBAN"): the comma-separated field in front of a masked IBAN is masked too.
 */
export const maskHolderBeforeIban = (s: string) => s.replace(/(^|,)([^,]{1,60}?)(\s*,\s*IBAN\b)/g, (_, lead: string, _name: string, tail: string) => `${lead}${lead ? ' ' : ''}[naam]${tail}`);

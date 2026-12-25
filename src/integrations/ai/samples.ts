import { stripPii } from '@/normalise/merchant';
import { maySendName } from '@/services/stores/identity';

// What a classifier (Jev or the owner's model) may see of a merchant's bank rows: its name only when it is not a
// private person's, and up to two PII-stripped descriptions. Shared by categorise and recurring (Jev everywhere).

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const NONE: ReadonlySet<string> = new Set();
/**
 * The name of an `iban:` key, or of a `name:` key that may be a person's (`people`: stores' personNamedKeys), is a private person's unless it is surely a business's
 * (maySendName). Such a name never leaves the phone: not as the classifier's payee, not inside a description.
 */
export const withheldName = (key: string, name: string | null | undefined, people: ReadonlySet<string> = NONE) => !!name && !maySendName(key, name, people);

export interface SampleRow { descriptionRaw: string; displayName: string | null; counterpartyName?: string | null }
/**
 * Up to two PII-stripped descriptions per merchant, for Jev and the model alike. A withheld name is masked wherever it appears, as the app shows it and as the bank wrote
 * it (the owner may call the payee "Mama"), before stripPii masks the rest ("Naam: …", "/NAME/…", IBANs); then the account holder's name in front of
 * an IBAN (maskHolderBeforeIban), before the cut.
 */
export function descriptionSamples(key: string, mine: SampleRow[], people: ReadonlySet<string> = NONE): string[] {
  const known = mine.flatMap((r) => [r.displayName, r.counterpartyName, r.counterpartyName?.split(/\s+via\s+/i)[0]]).map((n) => n?.replace(/\s+/g, ' ').trim() ?? '');
  const names = [...new Set(known)].filter((n) => n.length >= 3 && withheldName(key, n, people)).sort((a, b) => b.length - a.length);
  const mask = (d: string) => names.reduce((s, n) => s.replace(new RegExp(escapeRe(n), 'gi'), '[naam]'), d.replace(/\s+/g, ' '));
  return [...new Set(mine.map((r) => maskHolderBeforeIban(stripPii(mask(r.descriptionRaw))).slice(0, 120)))].slice(0, 2);
}

/**
 * A payment request's remittance names the account holder right before their IBAN ("Tikkie ID 0004…, Boodschappen,
 * S. de Boer, NL12…" → "…, [naam], IBAN"): the comma-separated field in front of a masked IBAN is masked too.
 */
export const maskHolderBeforeIban = (s: string) => s.replace(/(^|,)([^,]{1,60}?)(\s*,\s*IBAN\b)/g, (_, lead: string, _name: string, tail: string) => `${lead}${lead ? ' ' : ''}[naam]${tail}`);

import type { Db } from '@/data/db';
import { privateNames } from '@/data/repos/privateNames';
import { categories, merchantRules, receipts, subcategories, transactions } from '@/data/schema';
import { t, trStored } from '@/i18n';
import type { KnownNames } from '@/integrations/llm/people';
import { isBusinessName, partiesOf } from '@/normalise/merchant';
import { maySendName, personNamedKeys } from '@/services/stores/identity';

/** A payment between the owner's own accounts carries the owner's name. */
const OWN = 'transfer:own';
const LANGS = ['en', 'nl', 'ar'] as const;
/** Whether the name of a payment may be a person's: the one rule for payees (identity.ts), the owner's own, and one without a key (after "Reset shops"): nobody knows who that is. */
export const personsPayment = (key: string, name: string, people: ReadonlySet<string>): boolean => key === OWN || !maySendName(key, name, people) || (!key && !isBusinessName(name));

/**
 * Everybody whose name the Assistant sends as a code: the household, the owner, and every payee that may be a person, by the name the app shows and by the bank's
 * (integrations/llm/people.ts). With them the names of companies, which stay whole, and the words of the categories, with the rent (no category of its own), which name nobody
 * even when a payee is called "Huur".
 */
export async function knownNames(db: Db): Promise<KnownNames> {
  const household = await privateNames(db);
  if (!household) throw new Error('the names that stay on the phone cannot be read');
  const keys = await personNamedKeys(db);
  const people = new Set(household);
  const companies = new Set<string>();
  const add = (key: string, name: string | null) => {
    if (!name?.trim()) return;
    if (!personsPayment(key, name, keys)) { companies.add(name); return; }
    people.add(name);
    for (const one of partiesOf(name)) (isBusinessName(one) ? companies : people).add(one); // "L. Anker e/o K. Mus", "Hr J de Wit", "Kees Voorbeeld via Tikkie"
  };
  for (const r of await db.selectDistinct({ key: transactions.merchantKey, shown: transactions.displayName, bank: transactions.counterpartyName }).from(transactions)) { add(r.key, r.shown); add(r.key, r.bank); }
  for (const r of await db.select({ key: merchantRules.merchantKey, name: merchantRules.displayName }).from(merchantRules)) add(r.key, r.name);
  for (const r of await db.selectDistinct({ name: receipts.merchant }).from(receipts)) companies.add(r.name);
  const filed = [...(await db.select({ name: categories.name }).from(categories)), ...(await db.select({ name: subcategories.name }).from(subcategories))];
  return { people: [...people], companies: [...companies], words: [...filed.flatMap(({ name }) => [name, ...LANGS.map((lang) => trStored(name, lang))]), ...LANGS.map((lang) => t('rent', lang))] };
}

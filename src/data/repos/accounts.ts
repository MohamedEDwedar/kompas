import { asc } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts } from '../schema';

export interface AccountRow {
  id: number;
  name: string;
  short: string;
  ibanMasked: string;
  role: 'current' | 'savings';
  inBudget: boolean;
  balanceCents: number | null;
  balanceAsOf: string | null;
}

// "NL•• •••• 1234": country code kept, check digits and bank code masked, last 4 digits kept
// (matches the prototype's copy block, prototype/parts/4b-extra-screens.html:107).
export function maskIban(iban: string | null): string {
  if (!iban || iban.length < 4) return '';
  return `${iban.slice(0, 2)}•• •••• ${iban.slice(-4)}`;
}

// No "short name" column exists; the first word of the account name is close enough for the demo banks
// ("ABN AMRO betaal" -> "ABN", "bunq" -> "bunq"). Shared with transactions.ts's accountShort.
export function shortName(name: string): string {
  return name.split(' ')[0] ?? '';
}

export async function listAccounts(db: Db): Promise<AccountRow[]> {
  const rows = await db.select().from(accounts).orderBy(asc(accounts.id));
  return rows.map((a) => ({
    id: a.id,
    name: a.name,
    short: shortName(a.name),
    ibanMasked: maskIban(a.iban),
    role: a.role === 'savings' ? 'savings' : 'current', // card/credit/other read as a payment account
    inBudget: !!a.inBudget,
    balanceCents: a.balanceCents,
    balanceAsOf: a.balanceAsOf,
  }));
}

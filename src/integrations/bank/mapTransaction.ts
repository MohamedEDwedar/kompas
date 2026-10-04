import type { InferInsertModel } from 'drizzle-orm';
import type { transactions } from '@/data/schema';
import { dedupeHash } from '@/integrations/import';
import { parserFor } from './parsers';
import type { BankTransaction } from './types';

/**
 * One booked aggregator transaction as a `transactions` row; pending rows wait until they are booked.
 * The merchant key and category are left to the sync's post-processing, like a CAMT import. The dedupe
 * hash is the CAMT one on its fallback key (external ref null) until the first real sync shows whether
 * ABN AMRO's entry_reference equals the CAMT AcctSvcrRef (build plan Task 5).
 */
export function bankTransactionToRow(t: BankTransaction, acct: { id: number; iban: string; aspspName: string }, aggregatorId: string, now: Date): InferInsertModel<typeof transactions> | null {
  const bookingDate = t.bookingDate ?? t.valueDate;
  if (!t.booked || !bookingDate) return null;
  const p = parserFor(acct.aspspName).parse({ remittance: t.remittance, counterpartyName: t.counterpartyName, counterpartyIban: t.counterpartyIban, bankCode: t.bankCode });
  const entry = { iban: acct.iban, bookingDate, valueDate: t.valueDate, amountCents: t.amountCents, currency: t.currency, counterpartyName: p.counterpartyName, counterpartyIban: p.counterpartyIban, descriptionRaw: p.descriptionRaw, externalRef: null, needsReview: false };
  return {
    accountId: acct.id, bookingDate, valueDate: t.valueDate, amountCents: t.amountCents, currency: t.currency, counterpartyName: p.counterpartyName, counterpartyIban: p.counterpartyIban,
    descriptionRaw: p.descriptionRaw, merchantKey: '', source: aggregatorId, externalRef: t.reference, dedupeHash: dedupeHash(entry), needsReview: 0, createdAt: now.toISOString(),
  };
}

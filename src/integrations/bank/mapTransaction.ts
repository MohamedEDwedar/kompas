import type { InferInsertModel } from 'drizzle-orm';
import type { transactions } from '@/data/schema';
import { dedupeHash } from '@/integrations/camt/parser';
import type { EbTransaction } from './enableBanking';
import { parserFor } from './parsers';

// "67.42" → 6742 from the string itself (never parseFloat); more than two decimals is refused, not rounded.
export function parseCents(amount: string): number | null {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/**
 * One booked Enable Banking transaction as a `transactions` row; pending rows wait until they are booked.
 * The merchant key and category are left to the sync's post-processing, like a CAMT import. The dedupe
 * hash is the CAMT one on its fallback key (external ref null) until the first real sync shows whether
 * ABN AMRO's entry_reference equals the CAMT AcctSvcrRef (build plan Task 5).
 */
export function mapEbTransaction(t: EbTransaction, acct: { id: number; iban: string; aspspName: string }, now: Date): InferInsertModel<typeof transactions> | null {
  if (t.status !== 'BOOK') return null;
  const bookingDate = t.booking_date ?? t.value_date;
  const abs = parseCents(t.transaction_amount?.amount ?? '');
  if (!bookingDate || abs == null) return null;
  const amountCents = t.credit_debit_indicator === 'DBIT' ? -abs : abs;
  const debit = t.credit_debit_indicator === 'DBIT';
  const p = parserFor(acct.aspspName).parse({
    remittance: t.remittance_information ?? [],
    counterpartyName: (debit ? t.creditor?.name : t.debtor?.name) ?? null,
    counterpartyIban: (debit ? t.creditor_account?.iban : t.debtor_account?.iban) ?? null,
    bankCode: t.bank_transaction_code?.description ?? null,
  });
  const entry = { iban: acct.iban, bookingDate, valueDate: t.value_date, amountCents, currency: t.transaction_amount.currency, counterpartyName: p.counterpartyName, counterpartyIban: p.counterpartyIban, descriptionRaw: p.descriptionRaw, externalRef: null, needsReview: false };
  return {
    accountId: acct.id, bookingDate, valueDate: t.value_date, amountCents, currency: entry.currency, counterpartyName: p.counterpartyName, counterpartyIban: p.counterpartyIban,
    descriptionRaw: p.descriptionRaw, merchantKey: '', source: 'enablebanking', externalRef: t.entry_reference, dedupeHash: dedupeHash(entry), needsReview: 0, createdAt: now.toISOString(),
  };
}

import type { AccountKind } from '@/data/repos/bankConnections';
import type { BankBalance, BankTransaction } from '../../types';
import type { EbBalance, EbTransaction } from './client';

// "67.42" → 6742 from the string itself (never parseFloat); more than two decimals is refused, not rounded.
export function parseCents(amount: string): number | null {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

const signed = (raw: string): number | null => {
  const s = raw.trim();
  const c = parseCents(s.replace(/^-/, ''));
  return c == null ? null : s.startsWith('-') ? -c : c;
};

/** Wire → neutral. Null when the amount is not an exact cent value (never rounded). Pending rows are kept, flagged `booked: false`. */
export function mapTransaction(t: EbTransaction): BankTransaction | null {
  const abs = parseCents(t.transaction_amount?.amount ?? '');
  if (abs == null) return null;
  const debit = t.credit_debit_indicator === 'DBIT';
  return {
    reference: t.entry_reference ?? null,
    amountCents: debit ? -abs : abs,
    currency: t.transaction_amount.currency,
    booked: t.status === 'BOOK',
    bookingDate: t.booking_date ?? null,
    valueDate: t.value_date ?? null,
    counterpartyName: (debit ? t.creditor?.name : t.debtor?.name) ?? null,
    counterpartyIban: (debit ? t.creditor_account?.iban : t.debtor_account?.iban) ?? null,
    remittance: t.remittance_information ?? [],
    bankCode: t.bank_transaction_code?.description ?? null,
  };
}

// cash_account_type (ISO 20022 ExternalCashAccountType1Code) → the account's kind.
export function kindOf(cashAccountType: string | null): AccountKind {
  if (!cashAccountType || cashAccountType === 'CACC') return 'current';
  if (cashAccountType === 'SVGS') return 'savings';
  if (cashAccountType === 'CARD') return 'card';
  return 'other';
}

/** Every balance; an amount that is not exact stays as a null entry, so the consumer (closing_booked, else the first) never takes another one in its place. */
export function mapBalances(list: EbBalance[]): BankBalance[] {
  return list.map((b) => ({ type: /^(CLBD|closingBooked)$/i.test(b.balance_type) ? ('closing_booked' as const) : ('other' as const), cents: signed(b.balance_amount.amount) }));
}

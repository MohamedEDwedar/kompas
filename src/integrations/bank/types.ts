import type { AccountKind } from '@/data/repos/bankConnections';

// A PSD2 account aggregator, neutral: amounts are signed integer cents, dates yyyy-MM-dd. Nothing outside
// providers/<vendor>/ knows a vendor's wire shapes (spec 2026-10-04-adapter-conversions §3.3).
export interface Bank { name: string; country: string; logo: string | null }
export interface AggregatorAccount { ref: string; iban: string | null; name: string | null; currency: string; kind: AccountKind }
export interface AggregatorCredentials { applicationId: string; privateKeyPem: string }
export interface BankTransaction {
  reference: string | null;
  amountCents: number;
  currency: string;
  booked: boolean;
  bookingDate: string | null;
  valueDate: string | null;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  remittance: string[];
  bankCode: string | null;
}
export interface BankBalance { type: 'closing_booked' | 'other'; cents: number }

export interface BankAggregator {
  id: string; // stored in bank_connections.aggregator
  storagePrefix: string; // the prefix of this aggregator's keystore and settings keys (secrets/keys.ts, bank/keys.ts)
  credentialSpec: { fields: { id: 'applicationId' | 'privateKeyPem'; label: string; secret: boolean }[] };
  verifyCredentials(c: AggregatorCredentials): Promise<void>;
  listBanks(country: string): Promise<Bank[]>;
  startConsent(i: { bank: { name: string; country: string }; redirectUrl: string; validUntil: string; state: string }): Promise<{ url: string }>;
  completeConsent(code: string): Promise<{ sessionId: string; accounts: AggregatorAccount[]; validUntil: string }>;
  revoke(sessionId: string): Promise<void>;
  transactions(accountRef: string, dateFrom: string, cursor?: string): Promise<{ items: BankTransaction[]; cursor: string | null }>;
  balances(accountRef: string): Promise<BankBalance[]>;
}

export class BankAuthError extends Error { name = 'BankAuthError'; } // 401: the session expired
export class BankRateLimited extends Error { name = 'BankRateLimited'; } // 429
export class BankHttpError extends Error {
  name = 'BankHttpError';
  constructor(public status: number, message = `bank ${status}`) { super(message); }
}
export class BankNetworkError extends Error { name = 'BankNetworkError'; } // no response at all

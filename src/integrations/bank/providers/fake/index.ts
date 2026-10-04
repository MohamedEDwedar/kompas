import { BankAuthError, BankHttpError, BankNetworkError, BankRateLimited, type BankAggregator, type BankBalance, type BankTransaction } from '../../types';

export type FakeMode = 'ok' | '401' | '429' | '500' | 'offline';

const TX: BankTransaction = {
  reference: 'fake-1', amountCents: -1250, currency: 'EUR', booked: true, bookingDate: '2026-04-02', valueDate: '2026-04-02',
  counterpartyName: 'FAKE SHOP', counterpartyIban: null, remittance: ['fake'], bankCode: null,
};

/** A scripted aggregator for sync tests and the one-adapter test: `script(mode)` makes every following call succeed or fail that way. */
export function makeFake(over: { transactions?: BankTransaction[]; balances?: BankBalance[] } = {}): { agg: BankAggregator; script: (m: FakeMode) => void } {
  let mode: FakeMode = 'ok';
  const gate = async () => {
    if (mode === 'offline') throw new BankNetworkError('offline');
    if (mode === '401') throw new BankAuthError('401');
    if (mode === '429') throw new BankRateLimited('429');
    if (mode === '500') throw new BankHttpError(500);
  };
  const agg: BankAggregator = {
    id: 'fake',
    storagePrefix: 'fake',
    credentialSpec: { fields: [], copy: { title: 'set-up-enable-banking', cardTitle: 'enable-banking', help: 'create-an-application-at-enable-banking-with-thi' } },
    verifyCredentials: gate,
    listBanks: async () => { await gate(); return [{ name: 'Fake Bank', country: 'NL', logo: null }]; },
    startConsent: async (i) => { await gate(); return { url: `https://fake.invalid/consent?state=${i.state}` }; },
    completeConsent: async () => { await gate(); return { sessionId: 'fake-session', validUntil: '2027-01-01T00:00:00Z', accounts: [{ ref: 'acct-1', iban: 'NL00FAKE0000000001', name: 'Fake current', currency: 'EUR', kind: 'current' }] }; },
    revoke: gate,
    transactions: async () => { await gate(); return { items: over.transactions ?? [TX], cursor: null }; },
    balances: async () => { await gate(); return over.balances ?? [{ type: 'closing_booked', cents: 100000 }]; },
  };
  return { agg, script: (m) => { mode = m; } };
}

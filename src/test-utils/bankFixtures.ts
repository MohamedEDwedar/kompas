import fs from 'node:fs';
import { kindOf, mapBalances, mapTransaction } from '@/integrations/bank/providers/enablebanking/map';
import type { BankAggregator } from '@/integrations/bank/types';

const fx = (n: string) => JSON.parse(fs.readFileSync(`tests/fixtures/enablebanking/${n}.json`, 'utf8'));

/** A neutral aggregator over the recorded Enable Banking pages; `fail` makes one account's calls throw. `calls` records what was asked. */
export function fixtureAggregator(opts: { fail?: Record<string, Error> } = {}) {
  const calls = { auth: [] as unknown[], deleted: [] as string[], banks: 0, log: [] as string[] };
  const agg: BankAggregator = {
    id: 'enablebanking',
    storagePrefix: 'eb',
    credentialSpec: { fields: [], copy: { title: 'set-up-enable-banking', cardTitle: 'enable-banking', help: 'create-an-application-at-enable-banking-with-thi' } },
    verifyCredentials: async () => {},
    listBanks: async () => { calls.banks++; return fx('aspsps').aspsps.map((a: { name: string; country: string; logo?: string | null }) => ({ name: a.name, country: a.country, logo: a.logo ?? null })); },
    startConsent: async (i) => { calls.auth.push(i); return { url: fx('auth').url }; },
    completeConsent: async () => {
      const s = fx('sessions');
      return { sessionId: s.session_id, validUntil: s.access.valid_until, accounts: s.accounts.map((a: { uid: string; account_id?: { iban?: string }; name?: string; product?: string; currency: string; cash_account_type: string | null }) => ({ ref: a.uid, iban: a.account_id?.iban ?? null, name: a.name ?? a.product ?? null, currency: a.currency, kind: kindOf(a.cash_account_type) })) };
    },
    revoke: async (id) => { calls.deleted.push(id); },
    transactions: async (uid, from, key) => {
      calls.log.push(`tx ${uid} ${from} ${key ?? ''}`.trim());
      if (opts.fail?.[uid]) throw opts.fail[uid];
      const page = fx(key ? 'accounts-transactions-p2' : 'accounts-transactions-p1');
      return { items: page.transactions.flatMap((t: never) => mapTransaction(t) ?? []), cursor: page.continuation_key ?? null };
    },
    balances: async (uid) => { calls.log.push(`bal ${uid}`); return mapBalances(fx('balances').balances); },
  };
  return { agg, calls };
}

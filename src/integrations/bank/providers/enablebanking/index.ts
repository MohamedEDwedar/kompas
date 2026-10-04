import type { BankAggregator, BankDeps } from '../../types';
import { BankAuthError, BankHttpError, BankNetworkError, BankRateLimited } from '../../types';
import { EbError, makeEbClient, type EbClient } from './client';
import { mintJwt } from './jwt';
import { kindOf, mapBalances, mapTransaction } from './map';

export type EnableBankingDeps = BankDeps;

const TTL = 3600;
const RENEW_BEFORE = 300;

async function convert<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (!(e instanceof EbError)) throw e;
    if (e.status === 0) throw new BankNetworkError(e.message);
    if (e.status === 401) throw new BankAuthError(e.message);
    if (e.status === 429) throw new BankRateLimited(e.message);
    throw new BankHttpError(e.status, e.message);
  }
}

export function makeEnableBanking(deps: EnableBankingDeps): BankAggregator {
  // One JWT per hour (RSA signing in JS is slow): reused until five minutes before it expires, as bankClientFromStore did.
  let jwt: { appId: string; token: string; exp: number } | null = null;
  const client: EbClient = makeEbClient({
    fetch: deps.fetch,
    token: async () => {
      const { applicationId, privateKeyPem } = await deps.credentials() as { applicationId: string; privateKeyPem: string };
      const s = Math.floor(deps.now().getTime() / 1000);
      if (!jwt || jwt.appId !== applicationId || jwt.exp - s < RENEW_BEFORE) jwt = { appId: applicationId, token: mintJwt(applicationId, privateKeyPem, deps.now(), TTL), exp: s + TTL };
      return jwt.token;
    },
  });
  return {
    id: 'enablebanking',
    storagePrefix: 'eb',
    // Stored as eb.applicationId (keystore) and eb.key (large store): phones already hold values under these names.
    credentialSpec: {
      copy: { title: 'set-up-enable-banking', cardTitle: 'enable-banking', help: 'create-an-application-at-enable-banking-with-thi' },
      fields: [
      { id: 'applicationId', key: 'applicationId', label: 'application-id', secret: false },
      { id: 'privateKeyPem', key: 'key', label: 'private-key-pem', secret: true, large: true, keepWhenEmpty: true, testID: 'bank-pem' },
    ] },
    // The old saveApplication check: mint a JWT (throws 'bad-key' for a key that is not RSA PEM), then GET /application.
    verifyCredentials: async (c) => {
      const applicationId = (c.applicationId ?? '').trim();
      const pem = (c.privateKeyPem ?? '').trim();
      mintJwt(applicationId, pem, deps.now());
      await convert(makeEbClient({ fetch: deps.fetch, token: async () => mintJwt(applicationId, pem, deps.now()) }).application());
    },
    listBanks: async (country) => (await convert(client.aspsps(country, 'personal'))).map((a) => ({ name: a.name, country: a.country, logo: a.logo })),
    startConsent: async (i) => ({ url: (await convert(client.auth({ aspsp: i.bank, redirectUrl: i.redirectUrl, validUntil: i.validUntil, state: i.state }))).url }),
    completeConsent: async (code) => {
      const s = await convert(client.session(code));
      return { sessionId: s.session_id, validUntil: s.access.valid_until, accounts: s.accounts.map((a) => ({ ref: a.uid, iban: a.iban, name: a.name ?? a.product, currency: a.currency, kind: kindOf(a.cash_account_type) })) };
    },
    revoke: (sessionId) => convert(client.deleteSession(sessionId)),
    transactions: async (ref, dateFrom, cursor) => {
      const r = await convert(client.transactions(ref, dateFrom, cursor));
      return { items: r.transactions.flatMap((t) => mapTransaction(t) ?? []), cursor: r.continuation_key };
    },
    balances: async (ref) => mapBalances(await convert(client.balances(ref))),
  };
}

import { getSecret } from '@/integrations/secrets/secureStore';
import { getLargeSecret } from '@/integrations/secrets/largeSecret';
import { LARGE, secretKey } from '@/integrations/secrets/keys';
import { makeEbClient, type EbClient } from './enableBanking';
import { mintJwt } from './jwt';

// The owner's Enable Banking application (DECISIONS #2): its id in the keystore, its RSA key encrypted in
// documents/secrets. Neither is ever logged, synced or backed up.
export const EB_APP_ID = secretKey.bankApplicationId;
export const EB_KEY = LARGE.bankKey;

const TTL = 3600;
const RENEW_BEFORE = 300;

/** A client for the stored application, or null when it is not set up on this phone (the bank step skips). */
export async function bankClientFromStore(deps: { fetch: typeof fetch; now: () => Date }): Promise<EbClient | null> {
  const [appId, pem] = await Promise.all([getSecret(EB_APP_ID), getLargeSecret(EB_KEY).catch(() => null)]);
  if (!appId || !pem) return null;
  let jwt: { token: string; exp: number } | null = null;
  // One JWT per hour: minting signs with RSA in JS, so it is reused until five minutes before it expires.
  const token = async () => {
    const s = Math.floor(deps.now().getTime() / 1000);
    if (!jwt || jwt.exp - s < RENEW_BEFORE) jwt = { token: mintJwt(appId, pem, deps.now(), TTL), exp: s + TTL };
    return jwt.token;
  };
  return makeEbClient({ fetch: deps.fetch, token });
}

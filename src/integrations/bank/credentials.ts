import { secretStore, largeSecretStore } from '@/integrations/secrets/registry';
import { readSecretOrNull } from '@/integrations/secrets/readOrNull';
import { secretKey } from '@/integrations/secrets/keys';
import { defaultAggregator } from './registry';
import type { BankAggregator, CredentialField, Credentials } from './types';

// The owner's application at the aggregator (DECISIONS #2). What it consists of is the aggregator's
// credentialSpec; this store keeps each field under `<storagePrefix>.<field.key>` (keystore, or the encrypted
// large store for a `large` field). Nothing here is ever logged, synced or backed up.
const nameOf = (agg: BankAggregator, f: CredentialField) => secretKey.bankCredential(agg.storagePrefix, f.key);
const trimmed = (v: string | undefined) => (v ?? '').trim();

/** Each field's stored value, null when missing. A keystore read that fails throws (a locked keystore is not "not set up");
 *  a large-store read that fails (a damaged encrypted file) counts as missing. */
export async function loadCredentials(agg: BankAggregator): Promise<Record<string, string | null>> {
  const fields = agg.credentialSpec.fields;
  const values = await Promise.all(fields.map((f) => (f.large ? readSecretOrNull('bank credential', () => largeSecretStore().get(nameOf(agg, f))) : secretStore().get(nameOf(agg, f)))));
  return Object.fromEntries(fields.map((f, i) => [f.id, values[i]]));
}

/** All values, or null when any field is missing or empty. */
const complete = (stored: Record<string, string | null>): Credentials | null => {
  const all = Object.entries(stored);
  return all.every(([, v]) => !!v) ? (Object.fromEntries(all) as Credentials) : null;
};

/** Checks the values with the aggregator first; only a working set is stored. An empty `keepWhenEmpty` field keeps
 *  the saved value (it is checked with it, and only the others are replaced). Large fields are written first and the
 *  rest after, so a failed write leaves the setup incomplete (not set up) rather than half-working. */
export async function saveCredentials(agg: BankAggregator, input: Credentials): Promise<void> {
  const fields = agg.credentialSpec.fields;
  const given = Object.fromEntries(fields.map((f) => [f.id, trimmed(input[f.id])]));
  const stored = fields.some((f) => f.keepWhenEmpty && !given[f.id]) ? await loadCredentials(agg) : {};
  const merged = Object.fromEntries(fields.map((f) => [f.id, given[f.id] || (f.keepWhenEmpty ? stored[f.id] ?? '' : '')]));
  await agg.verifyCredentials(merged);
  for (const f of [...fields.filter((x) => x.large), ...fields.filter((x) => !x.large)]) {
    if (f.keepWhenEmpty && !given[f.id]) continue;
    if (f.large) await largeSecretStore().put(nameOf(agg, f), merged[f.id]);
    else await secretStore().set(nameOf(agg, f), merged[f.id]);
  }
}

/** Set up only when every field is stored; `appId` is the first non-secret field (the application's public name). The UI's
 *  view: a failed read shows as not set up. */
export async function credentialInfo(agg: BankAggregator): Promise<{ configured: boolean; appId: string; appIdShort: string }> {
  const stored = await loadCredentials(agg).then(complete, () => null);
  const idField = agg.credentialSpec.fields.find((f) => !f.secret);
  const appId = stored && idField ? stored[idField.id] : '';
  return { configured: !!stored, appId, appIdShort: appId.slice(0, 8) };
}

/** The aggregator for the stored application, or null when it is not set up on this phone (the bank step skips).
 *  Rejects when the keystore cannot be read. */
export async function aggregatorFromStore(deps: { fetch: typeof fetch; now: () => Date }): Promise<BankAggregator | null> {
  let creds: Credentials | null = null;
  const agg = defaultAggregator({ ...deps, credentials: async () => { if (!creds) throw new Error('bank: no credentials'); return creds; } });
  creds = complete(await loadCredentials(agg));
  return creds ? agg : null;
}

/** Forgets the stored application (every field), as Reset everything promises. A field already gone is fine. */
export async function clearCredentials(agg: BankAggregator): Promise<void> {
  for (const f of agg.credentialSpec.fields) {
    await (f.large ? largeSecretStore().delete(nameOf(agg, f)) : secretStore().delete(nameOf(agg, f)));
  }
}

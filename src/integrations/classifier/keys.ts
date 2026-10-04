import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { getApiKey, setApiKey } from '@/integrations/llm/secrets';
import { readSecretOrNull } from '@/integrations/secrets/readOrNull';
import { classifierConfig, providerSettings } from './config';

// The classifier's key: in the OS keystore only (llm/secrets.ts), under the active provider's `keyName`
// (config/classifier.json; `typesafe` → `llm.key.typesafe`, the name installed phones already hold). A 401 anywhere
// sets KEY_REFUSED (the stored setting name predates this layer and is kept); a new key or a working test clears it.

export const KEY_REFUSED = 'mailTriage.keyRefused';

const keyName = (): string => {
  const id = classifierConfig().provider;
  const name = providerSettings(id).keyName;
  return typeof name === 'string' && name ? name : id;
};

/** The stored key, refused or not; null without one. */
export const classifierKey = (): Promise<string | null> => getApiKey(keyName());
/** A keystore failure counts as no key (logged once by readSecretOrNull). */
export const classifierKeyOrNull = (): Promise<string | null> => readSecretOrNull('classifier key', classifierKey);

/** Stores a key (already normalised) and clears a remembered refusal: a new key gets a new chance. */
export async function saveClassifierKey(db: Db, key: string): Promise<void> {
  await setApiKey(keyName(), key);
  await setSetting(db, KEY_REFUSED, false);
}

/** Forgets the key and its refusal. */
export async function forgetClassifierKey(db: Db): Promise<void> {
  await setApiKey(keyName(), null);
  await setSetting(db, KEY_REFUSED, false);
}

export const classifierKeyRefused = async (db: Db): Promise<boolean> => !!(await getSetting<boolean>(db, KEY_REFUSED));
export const setClassifierKeyRefused = (db: Db, refused: boolean): Promise<void> => setSetting(db, KEY_REFUSED, refused);

/** The stored key when there is one and the provider has not refused it; otherwise null. */
export async function usableClassifierKey(db: Db): Promise<string | null> {
  const key = await classifierKeyOrNull();
  if (!key) return null;
  return (await classifierKeyRefused(db)) ? null : key;
}

/** Whether classification can be asked: a key is stored and not refused. */
export const classifierReady = async (db: Db): Promise<boolean> => (await usableClassifierKey(db)) !== null;

// Key hygiene before storing (Settings → AI): trim a pasted key; refuse empty, internal whitespace, control or
// non-ASCII characters — only printable ASCII survives.
export function normalizeKey(raw: string): string | null {
  const k = raw.trim();
  return k && /^[\x21-\x7e]+$/.test(k) ? k : null;
}

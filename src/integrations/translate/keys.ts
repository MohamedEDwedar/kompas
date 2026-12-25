import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { getApiKey, setApiKey } from '@/integrations/llm/secrets';
import { readSecretOrNull } from '@/integrations/secrets/readOrNull';
import { translateConfig } from './config';
import { engine } from './registry';
import { TranslateError } from './types';
import { addChars } from './usage';

// The owner's Google key: in the OS keystore only (llm/secrets.ts, llm.key.<keyId>), never in settings, a log or a backup.
// Saving it is what switches the translation of incoming texts on: without it nothing is sent, to anyone. A key Google
// refused is remembered (a note in Settings) until another one is saved or a test succeeds.

const KEY_REFUSED = 'translate.keyRefused';
/** What "Test translation" sends: always this, never a text of the owner. */
const SAMPLE = 'Huur september';

const keyId = () => translateConfig().keyId;
const storedKey = (): Promise<string | null> => readSecretOrNull('translate key', () => getApiKey(keyId()));

export const keyRefused = async (db: Db): Promise<boolean> => !!(await getSetting<boolean>(db, KEY_REFUSED));
export const setKeyRefused = (db: Db, refused: boolean): Promise<void> => setSetting(db, KEY_REFUSED, refused);

/** The stored key, unless Google refused it. */
export async function usableKey(db: Db): Promise<string | null> {
  const key = await storedKey();
  return key && !(await keyRefused(db)) ? key : null;
}

/** Stores a pasted key; false (and nothing stored) when the text cannot be one: empty, a space in it, or not plain ASCII. */
export async function saveKey(db: Db, raw: string): Promise<boolean> {
  const key = raw.trim();
  if (!/^[\x21-\x7e]+$/.test(key)) return false;
  await setApiKey(keyId(), key);
  await setKeyRefused(db, false);
  return true;
}

export async function forgetKey(db: Db): Promise<void> {
  await setApiKey(keyId(), null);
  await setKeyRefused(db, false);
}

/** "•••• 1a2b": enough to recognise the key; of a text too short to be one, nothing. Null without a key. */
export async function maskedKey(): Promise<string | null> {
  const key = await storedKey();
  return key && (key.length >= 12 ? `•••• ${key.slice(-4)}` : '••••');
}

/** Translates the sample with the stored key, refused or not. Remembers a refusal, lifts it when it works, counts the characters. */
export async function testKey(db: Db, opts: { fetchImpl?: typeof fetch; now?: Date } = {}): Promise<'ok' | 'auth' | 'rate-limit' | 'network'> {
  const key = await storedKey();
  if (!key) return 'auth';
  try {
    await engine().translate([SAMPLE], 'en', key, opts.fetchImpl);
  } catch (e) {
    const code = e instanceof TranslateError && e.code !== 'bad-reply' ? e.code : 'network';
    if (code === 'auth') await setKeyRefused(db, true);
    return code;
  }
  await setKeyRefused(db, false);
  await addChars(db, opts.now ?? new Date(), SAMPLE.length);
  return 'ok';
}

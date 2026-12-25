import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { getApiKey, setApiKey } from '@/integrations/llm/secrets';
import { readSecretOrNull } from '@/integrations/secrets/readOrNull';
import { translateConfig } from './config';

// The owner's Google key: in the OS keystore only (llm/secrets.ts, llm.key.<keyId>), never in settings, a log or a backup.
// A saved key that a test worked with is what switches the translation of incoming texts on: without one nothing is sent, to
// anyone (gate.ts). What is known of the key is a setting: a new one is of no use before "Test translation" worked, and one
// Google refused is of none until a test works again.

const KEY_STATE = 'translate.keyState';
export type KeyState = 'new' | 'works' | 'refused';

const keyId = () => translateConfig().keyId;
/** The key, whatever is known of it: for gate.ts, which tests it. Everything else asks usableKey. */
export const storedKey = (): Promise<string | null> => readSecretOrNull('translate key', () => getApiKey(keyId()));

/** `new` for anything that does not say otherwise. */
export async function keyState(db: Db): Promise<KeyState> {
  const s = await getSetting<unknown>(db, KEY_STATE);
  return s === 'works' || s === 'refused' ? s : 'new';
}
export const setKeyState = (db: Db, s: KeyState): Promise<void> => setSetting(db, KEY_STATE, s);

/** The stored key, once a test worked with it and Google did not refuse it since. */
export async function usableKey(db: Db): Promise<string | null> {
  const key = await storedKey();
  return key && (await keyState(db)) === 'works' ? key : null;
}

/** Stores a pasted key; false (and nothing stored) when the text cannot be one: empty, a space in it, or not plain ASCII. */
export async function saveKey(db: Db, raw: string): Promise<boolean> {
  const key = raw.trim();
  if (!/^[\x21-\x7e]+$/.test(key)) return false;
  await setKeyState(db, 'new'); // before the key: what worked was the old one
  await setApiKey(keyId(), key);
  return true;
}

export async function forgetKey(db: Db): Promise<void> {
  await setApiKey(keyId(), null);
  await setKeyState(db, 'new');
}

/** "•••• 1a2b": enough to recognise the key; of a text too short to be one, nothing. Null without a key. */
export async function maskedKey(): Promise<string | null> {
  const key = await storedKey();
  return key && (key.length >= 12 ? `•••• ${key.slice(-4)}` : '••••');
}

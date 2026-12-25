import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { demoTranslation } from '@/data/demo/translation';
import { listedNames, saveNames } from '@/data/repos/privateNames';
import { setSetting } from '@/data/repos/settings';
import { charsThisMonth, forgetKey, incomingMode, keyState, maskedKey, MODE_KEY, modelRefused, monthUsedUp, NAMES_KEY, saveKey, testKey, type IncomingMode, type KeyState } from '@/integrations/translate';
import { getClock } from '@/lib/clock';
import { resetLazy } from '@/services/translate/lazy';
import { useSession } from '@/state/session';
import { invalidate, qk } from './queryKeys';

// Settings → Assistant → Translation, and what Assistant and Language say of it. The key itself never comes here: only its last
// four characters, from the keystore's side (integrations/translate/keys.ts).

export interface TranslationState {
  /** Something can really be translated: a test worked with the key, the switch is on and the list of names can be read. */
  on: boolean;
  mode: IncomingMode;
  /** "•••• 1a2b"; null without a key. */
  masked: string | null;
  key: KeyState;
  /** Characters sent to Google this month. */
  used: number;
  /** The limit of the month is reached: nothing more goes to Google. */
  usedUp: boolean;
  /** What the owner put on the list; null when it cannot be read (S-32). */
  names: string[] | null;
  household: boolean;
  /** What the owner's model last refused with; null when it did not. */
  modelRefused: number | null;
}

export async function loadTranslationState(db: Db, now: Date): Promise<TranslationState> {
  const [mode, masked, key, used, { names, household }, refused] = await Promise.all([incomingMode(db), maskedKey(), keyState(db), charsThisMonth(db, now), listedNames(db), modelRefused(db)]);
  return { on: !!masked && key === 'works' && mode === 'mine' && names !== null, mode, masked, key, used, usedUp: monthUsedUp(used), names, household, modelRefused: refused };
}

/** "Remove key and names" (S-28): the key first, so the names are never gone while something could still be sent. */
export async function forgetTranslation(db: Db): Promise<void> {
  await forgetKey(db);
  await setSetting(db, NAMES_KEY, []);
}

export type KeyTest = Awaited<ReturnType<typeof testKey>>;
export interface TranslationSettings {
  /** Null until it is read. */
  state: TranslationState | null;
  setMode(mode: IncomingMode): Promise<void>;
  /** Stores a pasted key and tests it at once, with the constant: `invalid` (nothing stored) when the text cannot be a key. */
  paste(raw: string): Promise<KeyTest | 'invalid'>;
  test(): Promise<KeyTest>;
  /** `shown`: the names as the sheet had read them. */
  saveNames(names: readonly string[], shown: readonly string[]): Promise<void>;
  forget(): Promise<void>;
}

// The demo stores nothing and asks nobody.
export function useTranslationSettings(): TranslationSettings {
  const demo = useSession((s) => s.demo);
  const frame = useSession((s) => s.state);
  const client = useQueryClient();
  const q = useQuery({ queryKey: [qk.translationSettings], enabled: !demo, queryFn: () => loadTranslationState(getDb(), getClock()()) });
  if (demo) return { state: demoTranslation(frame), setMode: async () => undefined, paste: async () => 'ok', test: async () => 'ok', saveNames: async () => undefined, forget: async () => undefined };
  /** Also after a failure: a part of it can be stored. Pages ask again for what they show without a translation. */
  const write = async <T,>(what: (db: Db) => Promise<T>): Promise<T> => {
    try {
      return await what(getDb());
    } finally {
      resetLazy();
      await invalidate(client, 'incomingText');
    }
  };
  const test = (db: Db) => testKey(db, { now: getClock()() });
  return {
    state: q.data ?? null,
    setMode: (mode) => write((db) => setSetting(db, MODE_KEY, mode)),
    paste: (raw) => write(async (db) => ((await saveKey(db, raw)) ? test(db) : 'invalid')),
    test: () => write(test),
    saveNames: (names, shown) => write((db) => saveNames(db, names, shown)),
    forget: () => write(forgetTranslation),
  };
}

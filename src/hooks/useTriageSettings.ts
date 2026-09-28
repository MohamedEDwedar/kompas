// Settings → AI, "Snelle e-mailcontrole (TypeSafe Jev)" (mail triage spec §3.3): the TypeSafe key (keystore only),
// the opt-in mail check (setting `mailTriage`, off by default) and a one-question connection test. A 401 anywhere
// (this test, or a sync in Task 5) sets `mailTriage.keyRefused`; a new key or a working test clears it.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { markOldMailTriaged } from '@/data/repos/tasks';
import { setApiKey } from '@/integrations/llm/secrets';
import { normalizeKey, systemOne, typesafeKey, TypeSafeAuthError, type SystemOneRequest } from '@/integrations/typesafe/client';
import { getClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { TRIAGE_BACKLOG_DAYS } from '@/integrations/mail/triageQuestions';
import { qk } from './queryKeys';

export type TriageTestResult = 'ok' | 'auth' | 'network';

// Switching the check on leaves older mail alone: the first pass reads only the last 14 days.
export { TRIAGE_BACKLOG_DAYS };
const DAY_MS = 86_400_000;

// The smallest request that proves the key and the endpoint: one yes/no question about one word.
export const TEST_REQUEST: SystemOneRequest = { state: { text: 'test' }, questions: { ok: { type: 'noul', instructions: 'Is `text` the word test?' } } };

// "ts-••••3456": the key's own prefix and last four characters, never the key; a short key shows nothing of itself.
export const maskKey = (k: string) => (k.length >= 12 ? `${k.slice(0, 3)}••••${k.slice(-4)}` : '••••');

/** A pasted key: `null` forgets it (and turns the check off). A text that is not a key stores nothing → false. */
export async function saveTriageKey(db: Db, raw: string | null): Promise<boolean> {
  if (raw === null) {
    await setApiKey('typesafe', null);
    await setSetting(db, 'mailTriage', false);
    await setSetting(db, 'mailTriage.keyRefused', false);
    return true;
  }
  const key = normalizeKey(raw);
  if (!key) return false;
  await setApiKey('typesafe', key);
  await setSetting(db, 'mailTriage.keyRefused', false);
  return true;
}

/** The mail check switch. It cannot go on without a key; on, the backlog before the last 14 days is marked checked. */
export async function setTriageEnabled(db: Db, on: boolean, now: Date): Promise<void> {
  if (on) {
    if (!(await typesafeKey())) return;
    await markOldMailTriaged(db, new Date(now.getTime() - TRIAGE_BACKLOG_DAYS * DAY_MS).toISOString(), now);
  }
  await setSetting(db, 'mailTriage', on);
}

/**
 * "Test verbinding": one tiny call. ok → a remembered refusal is cleared (the key works again, so routing goes back
 * to Jev); 401 → the key is refused (remembered); anything else that fails → no connection.
 */
export async function testTriageConnection(db: Db, key: string, f: typeof fetch = fetch): Promise<TriageTestResult> {
  try {
    await systemOne(db, key, TEST_REQUEST, f, { promptVersion: 'test@v1' });
    if (await getSetting<boolean>(db, 'mailTriage.keyRefused')) await setSetting(db, 'mailTriage.keyRefused', false);
    return 'ok';
  } catch (e) {
    if (e instanceof TypeSafeAuthError) {
      await setSetting(db, 'mailTriage.keyRefused', true);
      return 'auth';
    }
    return 'network';
  }
}

export interface TriageSettings {
  hasKey: boolean;
  masked: string | null;
  enabled: boolean;
  refused: boolean;
  /** false: the pasted text is not a key and was not stored. */
  setKey(k: string | null): Promise<boolean>;
  setEnabled(on: boolean): Promise<void>;
  /** Without a key there is nothing to test: 'auth', and no request. */
  test(): Promise<TriageTestResult>;
}

const QUERY_KEY = [qk.triageSettings];
interface TriageState { hasKey: boolean; masked: string | null; enabled: boolean; refused: boolean }
const NONE: TriageState = { hasKey: false, masked: null, enabled: false, refused: false };

async function loadTriageState(db: Db): Promise<TriageState> {
  const [key, enabled, refused] = await Promise.all([typesafeKey().catch(() => null), getSetting<boolean>(db, 'mailTriage'), getSetting<boolean>(db, 'mailTriage.keyRefused')]);
  return { hasKey: !!key, masked: key ? maskKey(key) : null, enabled: !!key && !!enabled, refused: !!refused };
}

// The demo has no key ("niet ingesteld", switch off) and never touches the keystore.
export function useTriageSettings(): TriageSettings {
  const demo = useSession((s) => s.demo);
  const client = useQueryClient();
  const q = useQuery({ queryKey: QUERY_KEY, enabled: !demo, queryFn: () => loadTriageState(getDb()) });
  const refresh = () => client.invalidateQueries({ queryKey: QUERY_KEY });
  const state = demo ? NONE : q.data ?? NONE;
  return {
    ...state,
    setKey: async (k) => {
      if (demo) return true;
      const ok = await saveTriageKey(getDb(), k);
      await refresh();
      return ok;
    },
    setEnabled: async (on) => {
      if (demo) return;
      await setTriageEnabled(getDb(), on, getClock()());
      await refresh();
    },
    test: async () => {
      const key = demo ? null : await typesafeKey().catch(() => null);
      if (!key) return 'auth';
      const r = await testTriageConnection(getDb(), key);
      await refresh();
      return r;
    },
  };
}

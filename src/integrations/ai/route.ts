import type { Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { modelReady } from '@/integrations/model';
import { typesafeKey } from '@/integrations/typesafe/client';

// Task 4b: two AI choices across the app. "Snel sorteren" (TypeSafe Jev) answers every classification task;
// "Slimme assistent" (the owner's model, `ai.default` plus hidden `ai.<task>` overrides) does everything else.
// Every call site asks engineFor which of the two — or neither ('rules': nothing is sent) — does its task.
export type Engine = 'jev' | 'model' | 'rules';
export const JEV_TASKS = ['mailClassify', 'categorise', 'itemKinds', 'mailTriage', 'storeMatch', 'payeeType', 'storeName', 'storeLabel', 'listWord', 'productEquivalence', 'recurringKind', 'receiptProduct', 'paymentMethod', 'refundMatch', 'wishMatch', 'senderDiscovery', 'toneGuard', 'chatRouting'] as const;
export type JevTask = (typeof JEV_TASKS)[number];

// The classification tasks that also have a model prompt, so the model can stand in for Jev without a key.
const MODEL_PROMPT: ReadonlySet<string> = new Set<JevTask>(['mailClassify', 'categorise', 'itemKinds']);
const isJevTask = (task: string): task is JevTask => (JEV_TASKS as readonly string[]).includes(task);

/** The TypeSafe key when one is stored and Jev has not refused it (a 401 sets `mailTriage.keyRefused`). */
export async function jevKey(db: Db): Promise<string | null> {
  const key = await typesafeKey().catch(() => null);
  if (!key) return null;
  return (await getSetting<boolean>(db, 'mailTriage.keyRefused')) ? null : key;
}

// The owner's model side lives in the model layer (docs/model.md); re-exported for the callers that route here.
export { modelReady, rememberModels, visionReady } from '@/integrations/model';

export async function engineFor(db: Db, task: string): Promise<Engine> {
  if (isJevTask(task)) {
    if (await jevKey(db)) return 'jev';
    return MODEL_PROMPT.has(task) && (await modelReady(db, task)) ? 'model' : 'rules';
  }
  return (await modelReady(db, task)) ? 'model' : 'rules';
}

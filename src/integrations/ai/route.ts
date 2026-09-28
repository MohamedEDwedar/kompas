import type { Db } from '@/data/db';
import { modelReady } from '@/integrations/model';
import { classifierReady } from '@/integrations/classifier';

// Task 4b: two AI choices across the app. "Snel sorteren" (the classifier, src/integrations/classifier) answers every
// classification task; "Slimme assistent" (the owner's model, `ai.default` plus hidden `ai.<task>` overrides) does
// everything else. Every call site asks engineFor which of the two — or neither ('rules': nothing is sent) — does its task.
export type Engine = 'classifier' | 'model' | 'rules';
export const CLASSIFIER_TASKS = ['mailClassify', 'categorise', 'itemKinds', 'mailTriage', 'storeMatch', 'payeeType', 'storeName', 'storeLabel', 'listWord', 'productEquivalence', 'recurringKind', 'receiptProduct', 'paymentMethod', 'refundMatch', 'wishMatch', 'senderDiscovery', 'toneGuard', 'chatRouting', 'invoiceMatch', 'orderMatch'] as const;
export type ClassifierTask = (typeof CLASSIFIER_TASKS)[number];

// The classification tasks that also have a model prompt, so the model can stand in for the classifier without a key.
const MODEL_PROMPT: ReadonlySet<string> = new Set<ClassifierTask>(['mailClassify', 'categorise', 'itemKinds']);
const isClassifierTask = (task: string): task is ClassifierTask => (CLASSIFIER_TASKS as readonly string[]).includes(task);

// The owner's model side lives in the model layer (docs/model.md); re-exported for the callers that route here.
export { modelReady, rememberModels, visionReady } from '@/integrations/model';

export async function engineFor(db: Db, task: string): Promise<Engine> {
  if (isClassifierTask(task)) {
    // A key stored and not refused (a 401 is remembered until the key changes).
    if (await classifierReady(db)) return 'classifier';
    return MODEL_PROMPT.has(task) && (await modelReady(db, task)) ? 'model' : 'rules';
  }
  return (await modelReady(db, task)) ? 'model' : 'rules';
}

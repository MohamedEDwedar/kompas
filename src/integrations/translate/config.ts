import raw from '../../../config/translate.json';
import type { TextKind } from './types';

// config/translate.json, typed: the one place the vendor is chosen, its key is named and the cost guard is set.
export interface TranslateConfig {
  provider: string;
  keyId: string;
  monthlyFreeChars: number;
  monthlyStopChars: number;
  maxBatchesPerSync: number;
  /** How long one run may start new requests, in milliseconds. */
  stepBudgetMs: number;
  /** How many days back the step after a sync looks for texts to translate. */
  stepDays: number;
  /** One request to the owner's model: the most texts, the most characters (the machine's text included), and the time for it. */
  model: { maxPerRequest: number; maxCharsPerRequest: number; timeoutMs: number };
  /** Kinds of text that go to the owner's own model only. */
  modelOnlyKinds: TextKind[];
  providers: Record<string, Record<string, unknown>>;
}
export const translateConfig = (): TranslateConfig => raw as TranslateConfig;
/** The settings under `providers.<id>`, read only by that adapter. */
export const providerSettings = (id: string): Record<string, unknown> => translateConfig().providers[id] ?? {};

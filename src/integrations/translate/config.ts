import raw from '../../../config/translate.json';

// config/translate.json, typed: the one place the vendor is chosen, its key is named and the cost guard is set.
export interface TranslateConfig {
  provider: string;
  keyId: string;
  monthlyFreeChars: number;
  monthlyStopChars: number;
  maxBatchesPerSync: number;
  providers: Record<string, Record<string, unknown>>;
}
export const translateConfig = (): TranslateConfig => raw as TranslateConfig;
/** The settings under `providers.<id>`, read only by that adapter. */
export const providerSettings = (id: string): Record<string, unknown> => translateConfig().providers[id] ?? {};

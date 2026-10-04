import raw from '../../../config/classifier.json';

// config/classifier.json, typed. The one place a provider is chosen (`provider`), named (`displayName`), and where
// the bands and the limits live; `providers.<id>` is read only by that adapter.

import type { BandThresholds } from '@/engine/bands';
export type { BandThresholds };
export interface ClassifierLimitsConfig {
  maxMailsPerSync: number;
  maxMailsListed: number;
  maxTriageTries: number;
  maxConsecutiveFailures: number;
  triageBudgetMs: number;
}
export interface ClassifierConfig {
  provider: string;
  displayName: string;
  bands: BandThresholds & { tasks?: Record<string, Partial<BandThresholds>> };
  limits: ClassifierLimitsConfig;
  providers: Record<string, Record<string, unknown>>;
}

export const classifierConfig = (): ClassifierConfig => raw as ClassifierConfig;

/** The settings under `providers.<id>`; an adapter validates the fields it reads. */
export const providerSettings = (id: string): Record<string, unknown> => classifierConfig().providers[id] ?? {};

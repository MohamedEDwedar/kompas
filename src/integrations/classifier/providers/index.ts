import { jev } from './jev';
import type { ClassifierProvider } from './types';

// The adapters Kompas ships. Adding a provider: its adapter file here, one line below, and its settings under
// `providers.<id>` in config/classifier.json; `provider` there picks it (docs/classifier.md).
export const PROVIDERS: readonly ClassifierProvider[] = [jev];

export type { ClassifierProvider, ProviderReply } from './types';

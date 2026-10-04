import { defaultAggregator } from './registry';
import type { BankAggregator } from './types';

// Settings rows (not secrets) of one aggregator: the pending consents and the bank list cache, under its prefix.
// Secret names (application id, key, sessions) live in integrations/secrets/keys.ts.
export const bankSettingKey = (agg: BankAggregator, name: string): string => `${agg.storagePrefix}.${name}`;
/** The pending-consent settings row of the configured aggregator (Reset clears it). */
export const pendingConnectKey = (): string => bankSettingKey(defaultAggregator({}), 'pendingConnect');

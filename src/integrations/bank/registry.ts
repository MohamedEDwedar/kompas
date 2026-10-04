import raw from '../../../config/bank.json';
import type { BankAggregator, BankDeps } from './types';

// Which aggregator answers: the first entry of config/bank.json `aggregators`. A second one is one adapter in
// providers/ plus one line in FACTORIES and one in the config. Adapters are required lazily (AGENTS.md §6), so
// the screen that only reads the redirect URL does not load the RSA signing code.
const FACTORIES: Record<string, (d: Partial<BankDeps>) => BankAggregator> = {
  enablebanking: (d) => require('./providers/enablebanking').makeEnableBanking({
    fetch: d.fetch ?? globalThis.fetch.bind(globalThis),
    now: d.now ?? (() => new Date()),
    credentials: d.credentials ?? (async () => { throw new Error('bank: no credentials source given'); }),
  }),
  fake: () => require('./providers/fake').makeFake().agg,
};

export const bankConfig = raw as { aggregators: { id: string }[]; redirectUrl: string; consentDays: number; historyDays: number };

export function aggregatorFor(id: string, deps: Partial<BankDeps>): BankAggregator {
  const make = FACTORIES[id];
  if (!make) throw new Error(`bank: no aggregator "${id}" (config/bank.json); known: ${Object.keys(FACTORIES).join(', ')}`);
  return make(deps);
}

export const defaultAggregator = (deps: Partial<BankDeps>): BankAggregator => aggregatorFor(bankConfig.aggregators[0].id, deps);

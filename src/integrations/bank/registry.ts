import raw from '../../../config/bank.json';
import type { BankAggregator } from './types';
import { makeEnableBanking, type EnableBankingDeps } from './providers/enablebanking';
import { makeFake } from './providers/fake';

// Which aggregator answers: the first entry of config/bank.json `aggregators`. A second one is one adapter in
// providers/ plus one line in FACTORIES and one in the config.
export type BankDeps = Partial<EnableBankingDeps>;

const FACTORIES: Record<string, (d: BankDeps) => BankAggregator> = {
  enablebanking: (d) => makeEnableBanking({
    fetch: d.fetch ?? globalThis.fetch.bind(globalThis),
    now: d.now ?? (() => new Date()),
    credentials: d.credentials ?? (async () => { throw new Error('bank: no credentials source given'); }),
  }),
  fake: () => makeFake().agg,
};

export const bankConfig = raw as { aggregators: { id: string }[]; redirectUrl: string; consentDays: number; historyDays: number };

export function aggregatorFor(id: string, deps: BankDeps): BankAggregator {
  const make = FACTORIES[id];
  if (!make) throw new Error(`bank: no aggregator "${id}" (config/bank.json); known: ${Object.keys(FACTORIES).join(', ')}`);
  return make(deps);
}

export const defaultAggregator = (deps: BankDeps): BankAggregator => aggregatorFor(bankConfig.aggregators[0].id, deps);

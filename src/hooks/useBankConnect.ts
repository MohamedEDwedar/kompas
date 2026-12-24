import { useQuery, useQueryClient } from '@tanstack/react-query';
import { urlOpener } from '@/platform/registry';
import { getDb } from '@/data/db';
import { setAccountInBudget } from '@/data/repos/bankConnections';
import { aggregatorFromStore } from '@/integrations/bank/credentials';
import { completeConnect, disconnect, applicationInfo, saveApplication, startConnect } from '@/integrations/bank/connect';
import type { BankAggregator, Credentials } from '@/integrations/bank/types';
import { getClock } from '@/lib/clock';
import { runAppSync } from '@/services/sync/appSync';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { invalidate } from './queryKeys';

// Phase 5: the owner's side of the bank connection — the application on this phone, the consent in the
// browser (kompas://bank/callback brings the owner back to app/bank/callback.tsx), renew, disconnect and
// which accounts count toward the budget. Every write refreshes the screens.
const now = () => getClock()();
const appAggregator = () => aggregatorFromStore({ fetch: (...a) => fetch(...a), now });
async function needAggregator(): Promise<BankAggregator> {
  const c = await appAggregator();
  if (!c) throw new Error('no-application');
  return c;
}

export function useBankApp() {
  const demo = useSession((s) => s.demo);
  return useQuery({ queryKey: [qk.bankApp], queryFn: applicationInfo, enabled: !demo });
}

export function useBankActions() {
  const client = useQueryClient();
  const done = () => invalidate(client, 'bank');
  return {
    /** Whether the owner's application is set up on this phone; a keystore that cannot be read rejects. */
    hasApplication: async () => (await appAggregator()) != null,
    save: async (values: Credentials) => {
      await saveApplication(values, { fetch: (...a) => fetch(...a), now });
      await done();
    },
    connect: async (aspsp: { name: string; country: string }) => {
      const { authorizationUrl } = await startConnect(getDb(), await needAggregator(), aspsp, now());
      await urlOpener().open(authorizationUrl);
    },
    renew: async (connectionId: number, aspsp: { name: string; country: string }) => {
      const { authorizationUrl } = await startConnect(getDb(), await needAggregator(), aspsp, now(), connectionId);
      await urlOpener().open(authorizationUrl);
    },
    complete: async (callbackUrl: string) => {
      const r = await completeConnect(getDb(), await needAggregator(), callbackUrl);
      await done();
      void runAppSync('manual'); // the new accounts' first sync, in the background
      return r;
    },
    disconnect: async (connectionId: number) => {
      await disconnect(getDb(), await appAggregator(), connectionId);
      await done();
    },
    setInBudget: async (accountId: number, inBudget: boolean) => {
      await setAccountInBudget(getDb(), accountId, inBudget);
      await done();
    },
  };
}

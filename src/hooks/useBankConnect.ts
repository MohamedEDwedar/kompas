import { useQuery, useQueryClient } from '@tanstack/react-query';
import { urlOpener } from '@/platform/registry';
import { getDb } from '@/data/db';
import { setAccountInBudget } from '@/data/repos/bankConnections';
import { bankClientFromStore } from '@/integrations/bank/credentials';
import { completeConnect, disconnect, applicationInfo, saveApplication, startConnect } from '@/integrations/bank/connect';
import type { EbClient } from '@/integrations/bank/enableBanking';
import { getClock } from '@/lib/clock';
import { runAppSync } from '@/services/sync/appSync';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { invalidate } from './queryKeys';

// Phase 5: the owner's side of the bank connection — the application on this phone, the consent in the
// browser (kompas://bank/callback brings the owner back to app/bank/callback.tsx), renew, disconnect and
// which accounts count toward the budget. Every write refreshes the screens.
const now = () => getClock()();
const appClient = () => bankClientFromStore({ fetch: (...a) => fetch(...a), now });
async function needClient(): Promise<EbClient> {
  const c = await appClient();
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
    save: async (applicationId: string, privateKeyPem: string) => {
      await saveApplication({ applicationId, privateKeyPem }, { fetch: (...a) => fetch(...a), now });
      await done();
    },
    connect: async (aspsp: { name: string; country: string }) => {
      const { authorizationUrl } = await startConnect(getDb(), await needClient(), aspsp, now());
      await urlOpener().open(authorizationUrl);
    },
    renew: async (connectionId: number, aspsp: { name: string; country: string }) => {
      const { authorizationUrl } = await startConnect(getDb(), await needClient(), aspsp, now(), connectionId);
      await urlOpener().open(authorizationUrl);
    },
    complete: async (callbackUrl: string) => {
      const r = await completeConnect(getDb(), await needClient(), callbackUrl, now());
      await done();
      void runAppSync('manual'); // the new accounts' first sync, in the background
      return r;
    },
    disconnect: async (connectionId: number) => {
      await disconnect(getDb(), await appClient(), connectionId);
      await done();
    },
    setInBudget: async (accountId: number, inBudget: boolean) => {
      await setAccountInBudget(getDb(), accountId, inBudget);
      await done();
    },
  };
}

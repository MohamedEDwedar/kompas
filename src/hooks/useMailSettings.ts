import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { disconnectMailbox } from '@/integrations/mail/oauth';
import { getDb } from '@/data/db';
import { listMailAccounts, listSenders } from '@/data/repos/mail';
import { mailAdapter } from '@/integrations/mail/registry';
import { t, tr } from '@/i18n';
import { formatTime, amsterdamDay, formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { mailData, mailModel, type MailData, type MailModel } from './useSettingsDemo';
import { invalidate, qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

// Phase 6c Task 3: Settings → E-mail on real data — the connected mailboxes and the senders Kompas reads. The
// demo keeps the prototype's rows (synchronous, for the visual gate).

export async function loadMailData(db: ReturnType<typeof getDb>, now: Date, lang: Lang): Promise<MailData> {
  const [accounts, senders] = await Promise.all([listMailAccounts(db), listSenders(db)]);
  const today = amsterdamDay(now);
  return {
    mailboxes: accounts.map((a) => ({
      id: a.id,
      expired: a.status !== 'connected',
      label: `${mailAdapter(a.provider).descriptor.name} · ${a.display}`,
      sub: a.lastSync
        ? tr(`read-only · last sync ${amsterdamDay(new Date(a.lastSync)) === today ? formatTime(a.lastSync, lang) : formatDay(amsterdamDay(new Date(a.lastSync)), 'en')}`, lang)
        : t('read-only-not-synced-yet', lang),
    })),
    senders: senders.filter((s) => s.status !== 'proposed').map((s) => ({ name: s.displayName, status: s.status as 'active' | 'blocked', sub: s.addressPattern })),
    proposed: senders.filter((s) => s.status === 'proposed').length,
  };
}

export function useMailSettings(): MailModel | undefined {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const real = useQuery({ queryKey: [qk.mail, lang], meta: FORMATTED, enabled: !demo, queryFn: async () => loadMailData(getDb(), now, lang) });
  if (demo) return mailModel(lang, mailData(true, lang));
  return real.data ? mailModel(lang, real.data) : undefined;
}

/** Disconnects a mailbox and refreshes the mail readers. */
export function useDisconnectMailbox() {
  const client = useQueryClient();
  return useCallback(async (id: number): Promise<void> => {
    await disconnectMailbox(getDb(), id);
    await invalidate(client, 'mailboxes');
  }, [client]);
}

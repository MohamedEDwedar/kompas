import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listMailAccounts, listSenders } from '@/data/repos/mail';
import { t, tr } from '@/i18n';
import { formatTime, amsterdamDay, formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { mailData, mailModel, type MailData, type MailModel } from './useSettingsDemo';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

// Phase 6c Task 3: Settings → E-mail on real data — the connected mailboxes and the senders Kompas reads. The
// demo keeps the prototype's rows (synchronous, for the visual gate).
const PROVIDER_NAME = { gmail_api: 'Gmail', graph: 'Outlook' } as const; // brand names, not prose

export async function loadMailData(db: ReturnType<typeof getDb>, now: Date, lang: Lang): Promise<MailData> {
  const [accounts, senders] = await Promise.all([listMailAccounts(db), listSenders(db)]);
  const today = amsterdamDay(now);
  return {
    mailboxes: accounts.map((a) => ({
      id: a.id,
      expired: a.status !== 'connected',
      label: `${PROVIDER_NAME[a.provider]} · ${a.display}`,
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

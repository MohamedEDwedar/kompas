import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { brand } from './brand';
import { t } from '@/i18n';
import { accountsCount, camtAccounts, connectionsSummary, expiresInDays } from '@/i18n/compose';
import { bankStatus } from '@/services/status/sourceStatus';
import { useSettingsSnapshot, type SettingsSnapshot } from '../useSettingsData';
import { useClock } from '@/lib/clock';
import { categoryColor } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { fixture } from '@/data/demo/fixture';
import type { ConnectionStatus } from '@/data/repos/bankConnections';
import type { IconName } from '@/components/icons.gen';
import { aspspList } from './aspsps';


// ---------------------------------------------------------------------------------------------
// Banks (prototype/parts/4c-extra-screens.html:125-139, Screen/SettingsBanks)
// ---------------------------------------------------------------------------------------------
export interface BankConnection {
  id: string;
  name: string;
  tileColor: string;
  icon: IconName;
  status?: { label: string; tone: 'fine' | 'tight' | 'over' };
  sub: string;
  route: string | null;
}
/** The accounts without a connection (C7 C-25). */
export const IMPORTED_ROUTE = '/settings/sources/banks/imported';
export interface BanksModel { summary: string; connections: BankConnection[] }

export function banksModel(lang: Lang): BanksModel {
  return {
    summary: t('2-connections-3-accounts', lang),
    connections: [
      {
        id: 'demo-abnamro', name: 'ABN AMRO', tileColor: brand(), icon: 'bank',
        status: { label: t('connected', lang), tone: 'fine' },
        sub: t('2-accounts-until-12-mar-updated-14-02', lang),
        route: '/settings/sources/banks/demo-abnamro',
      },
      {
        id: 'demo-bunq', name: 'bunq', tileColor: categoryColor('vers'), icon: 'bank',
        status: { label: t('expires-in-3-days', lang), tone: 'tight' },
        sub: t('1-account-renew-consent', lang),
        route: '/settings/sources/banks/demo-bunq',
      },
      // Screen/SettingsBanks' third row (a CAMT import, no live link): there is no
      // matching `accounts` row in the fixture (every seeded account is abnamro/bunq) — hardcoded here
      // to match the prototype rather than invented data (ruling 0).
      {
        id: 'camt', name: t('imported-statements', lang), tileColor: categoryColor(CATEGORY_KEY.other), icon: 'upload',
        sub: t('1-account-no-connection', lang),
        route: IMPORTED_ROUTE,
      },
    ],
  };
}

// Real data (closeout B, Phase 5): one row per connection, linking to its detail, then the prototype's
// "Geïmporteerd (CAMT)" row for accounts with no live link.
// Nothing at all reads "Nog niets" (the screen shows it inside the empty card).

/** A connection's chip on Banks and on its own page: it warns when Today does (from 14 days before the end), in the same calendar days. */
export function connectionChip(c: Parameters<typeof bankStatus>[0], now: Date, lang: Lang): { label: string; tone: 'fine' | 'tight' | 'over' } {
  const s = bankStatus(c, now);
  if (s.problem === 'expired') return { label: t('expired', lang), tone: 'over' };
  if (s.problem === 'consent-soon') return { label: expiresInDays(s.daysLeft ?? 0, lang), tone: 'tight' };
  return { label: t('connected', lang), tone: 'fine' };
}
export function realBanksModel(snap: SettingsSnapshot, now: Date, lang: Lang): BanksModel {
  const linked = snap.connections.reduce((a, c) => a + c.accountCount, 0);
  const connections: BankConnection[] = snap.connections.map((c, i) => {
    const aspsp = aspspList().find((a) => a.id === c.bankKey || a.name === c.aspspName);
    // Phase 5: each connection opens its own detail screen (numeric id).
    return { id: `connection-${c.id}`, name: c.aspspName || aspsp?.name || t('bank', lang), tileColor: i === 0 ? brand() : aspsp?.tileColor ?? brand(), icon: 'bank', status: connectionChip({ ...c, status: c.status as ConnectionStatus }, now, lang), sub: accountsCount(c.accountCount, undefined, lang), route: `/settings/sources/banks/${c.id}` };
  });
  if (snap.unlinkedAccounts > 0) {
    connections.push({ id: 'camt', name: t('imported-statements', lang), tileColor: categoryColor(CATEGORY_KEY.other), icon: 'upload', sub: camtAccounts(snap.unlinkedAccounts, lang), route: IMPORTED_ROUTE });
  }
  const accountTotal = linked + snap.unlinkedAccounts;
  return { summary: connections.length ? connectionsSummary(snap.connections.length, accountTotal, lang) : t('nothing-yet', lang), connections };
}
export function useBanks(): BanksModel | undefined {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const snap = useSettingsSnapshot();
  return demo ? banksModel(lang) : snap && realBanksModel(snap, now, lang);
}

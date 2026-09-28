import { useEffect } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useBankActions } from '@/hooks/useBankConnect';
import { t } from '@/i18n';
import { bankLinked } from '@/i18n/compose';
import { log } from '@/lib/log';

// Phase 5: kompas://bank/callback?code=…&state=… — the bank sends the owner back here after the consent.
// Nothing to show: the connection is completed and the bank list opens with a toast either way.
export function BankCallback({ code, state, error }: { code?: string; state?: string; error?: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const showToast = useOverlay((s) => s.showToast);
  const { complete } = useBankActions();
  useEffect(() => {
    const q = [['code', code], ['state', state], ['error', error]].filter(([, v]) => v != null).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&');
    complete(`kompas://bank/callback?${q}`)
      .then((r) => showToast(bankLinked(r.aspspName, r.accounts, lang)))
      .catch((e) => { log.error('bank.connect failed', String(e)); showToast(t('connecting-failed-try-again', lang)); })
      .finally(() => router.replace('/settings/banks'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <View testID="screen-bank-callback" style={{ flex: 1, backgroundColor: color.paper }} />;
}

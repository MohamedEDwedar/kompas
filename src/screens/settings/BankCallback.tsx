import { useEffect } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SyncStatus } from '@/components/SyncStatus';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useBankActions } from '@/hooks/useBankConnect';
import { t } from '@/i18n';
import { bankLinked } from '@/i18n/compose';
import { log } from '@/lib/log';

// Phase 5: kompas://bank/callback?code=…&state=… — the bank sends the owner back here after the consent.
// prototype Screen/BankCallback: the title and a progress line while the connection is finished (network calls),
// then the bank list opens with a toast either way. The demo only shows the frame: it has no consent to finish.
export function BankCallback({ code, state, error }: { code?: string; state?: string; error?: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const showToast = useOverlay((s) => s.showToast);
  const { complete } = useBankActions();
  useEffect(() => {
    if (demo) return;
    const q = [['code', code], ['state', state], ['error', error]].filter(([, v]) => v != null).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&');
    complete(`kompas://bank/callback?${q}`)
      .then((r) => showToast(bankLinked(r.aspspName, r.accounts, lang)))
      .catch((e) => { log.error('bank.connect failed', String(e)); showToast(t('connecting-failed-try-again', lang)); })
      .finally(() => router.replace('/settings/sources/banks'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View testID="screen-bank-callback" style={{ flex: 1, backgroundColor: color.paper }}>
      {/* A replace on purpose: this screen only finishes the connection and must not stay in the history behind Banks. */}
      <ScreenHeader back={{ label: t('banks', lang), onPress: () => router.replace('/settings/sources/banks') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('connecting-your-bank', lang)}</Txt>
        <View style={{ marginTop: 16 }}>
          <SyncStatus state="syncing" text={t('finishing-the-connection', lang)} />
        </View>
      </ScrollView>
    </View>
  );
}

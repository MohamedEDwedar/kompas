import { useRef } from 'react';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useReceiptSources, type ReceiptSourceRow } from '@/hooks/settings/receiptSources';
import { t } from '@/i18n';
import { storeConnected } from '@/i18n/compose';
import { useQueryClient } from '@tanstack/react-query';
import { useOverlay } from '@/state/overlay';
import { descriptorOf, sourceById } from '@/integrations/receipts/registry';
import { loginFailureOf } from '@/integrations/receipts/storeAuth';
import { webviewLogin } from '@/state/webviewLogin';
import { runAppSync } from '@/services/sync/appSync';
import { log } from '@/lib/log';
import { invalidate } from '@/hooks/queryKeys';

// prototype/parts/4-insights-settings.html:174-188 (Screen/SettingsReceipts). Each row is `.row.two`
// (ListRow `two`, 64px; D1 ruling: min-height rows keep List's default -1px border trick — no `autoHeight`):
// a name + optional status chip on l1, a sub line on l2, and an optional text button on the right. Only
// Jumbo's "Inloggen" (demo) and e-mail's "Beheer" have a real destination in the prototype (`go('settings-webview')`
// / `go('settings-mail')`); Lidl/Albert Heijn's "Uitloggen" has no `onclick` at all there, so it stays
// inert here too rather than inventing a toast copy nothing in i18n defines (ruling 0 — task-5-brief.md
// says "text buttons toast in demo", but the prototype itself never wires Uitloggen to anything).
function SourceRow({ row, onAction }: { row: ReceiptSourceRow; onAction?: () => void }) {
  return (
    <ListRow
      two
      title={row.name}
      chip={row.status ? { label: row.status, status: row.tone ?? 'fine' } : undefined}
      sub={row.sub}
      right={row.action && <Button label={row.action.label} variant="text" onPress={onAction} />}
    />
  );
}

export function Receipts() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const rows = useReceiptSources();
  const demo = useSession((s) => s.demo);
  const client = useQueryClient();
  const showToast = useOverlay((s) => s.showToast);
  const loggingIn = useRef(false); // a second tap on Sign in while the first login runs does nothing
  if (!rows) return null;

  // Phase 7: outside demo a store logs in through its page in the WebView, then syncs at once; the prototype's
  // "Uitloggen" (inert in the demo) logs out. Closing the login page cancels it without a message.
  const login = async (id: string) => {
    if (loggingIn.current) return;
    loggingIn.current = true;
    const src = sourceById(id)!;
    try {
      await src.login({ openWebView: (o) => webviewLogin.start({ ...o, sourceId: id }) });
    } catch (e) {
      if ((e as Error).message !== 'cancelled') {
        log.error('receipts.login failed', String(e));
        const failure = loginFailureOf(e);
        showToast(t(failure === 'credentials' ? 'sign-in-was-refused-try-again' : failure === 'network' ? 'no-connection-try-again' : failure === 'unknown' ? 'connecting-failed-try-again' : 'the-shop-changed-its-sign-in-update-kompas-and-t', lang));
      }
      return;
    } finally {
      loggingIn.current = false;
    }
    showToast(storeConnected(src.displayName, lang));
    void invalidate(client, 'receiptSources');
    await runAppSync('manual').catch((e) => log.error('receipts.first sync failed', String(e)));
  };
  const logout = async (id: string) => {
    await sourceById(id)!.logout().catch((e) => log.error('receipts.logout failed', String(e)));
    showToast(t('disconnected', lang));
    void invalidate(client, 'receiptSources');
  };
  const actionFor = (row: ReceiptSourceRow) => {
    const store = row.source && descriptorOf(row.source)?.kind === 'store' ? row.source : null;
    if (row.action?.kind === 'manage') return () => router.push('/settings/sources/email');
    if (demo || !store) return row.action?.kind === 'login' && row.source ? () => router.push(`/settings/sources/shops/login/${row.source}`) : undefined;
    return row.action?.kind === 'login' ? () => { void login(store); } : () => { void logout(store); };
  };

  return (
    <View testID="screen-settings-receipts" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('sources', lang), onPress: () => goBack(router, '/settings/sources') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('shop-apps', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('every-source-delivers-the-same-receipt-a-new-sho', lang)}</Txt>
        <View style={{ marginTop: 16 }}>
          <List card>
            {rows.map((row) => (
              <SourceRow
                key={row.name}
                row={row}
                onAction={actionFor(row)}
              />
            ))}
          </List>
        </View>
      </ScrollView>
    </View>
  );
}

import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { NotFound } from '@/components/NotFound';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { TextField } from '@/components/primitives/Field';
import { StatusCard } from '@/components/StatusCard';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';

// prototype/parts/4c-extra-screens.html:113-124, Screen/SettingsServer. Demo-only content — server
// URL/API key/connection status are fixture values, not wired to a real sync (task-3-brief.md Step 2).
// The phone build has no Kompas server or Telegram bot (server variant only; the hub lists these rows in
// demo only). Reached outside demo, the screen says it is not available rather than showing demo values.
export function Server() {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const router = useRouter();
  if (!demo) {
    return (
      <NotFound
        testID="screen-settings-server-unavailable"
        back={{ label: t('settings', lang), onPress: () => goBack(router, '/settings') }}
        icon="settings"
        text={t('not-available-yet', lang)}
        action={{ label: t('settings', lang), onPress: () => goBack(router, '/settings') }}
      />
    );
  }
  return <ServerScreen />;
}

function ServerScreen() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const showToast = useOverlay((s) => s.showToast);

  return (
    <View testID="screen-settings-server" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => goBack(router, '/settings') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('server', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('the-app-talks-to-your-own-kompas-server-over-tai', lang)}</Txt>
        <TextField label={t('server-url', lang)} value="https://kompas.tail4f2a.ts.net" readOnly ltr />
        <TextField label={t('api-key', lang)} value="kp_••••••••••••••••7c1e" readOnly ltr />
        <StatusCard
          variant="card"
          style={{ marginTop: 16 }}
          title={t('connection', lang)}
          chip={{ label: t('ok-42-ms', lang), status: 'fine' }}
          meta={t('kompas-api-0-8-last-sync-14-02', lang)}
        />
        <Button
          label={t('test-connection', lang)}
          variant="secondary"
          style={{ marginTop: 20 }}
          onPress={() => showToast(t('connection-ok-42-ms', lang))}
        />
      </ScrollView>
    </View>
  );
}

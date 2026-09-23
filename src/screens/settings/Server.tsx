import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Field } from '@/components/Field';
import { StatusCard } from '@/components/StatusCard';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';

// prototype/parts/4c-extra-screens.html:113-124, Screen/SettingsServer. Demo-only content — server
// URL/API key/connection status are fixture values, not wired to a real sync (task-3-brief.md Step 2).
export function Server() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { showToast } = useOverlay();

  return (
    <View testID="screen-settings-server" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('server', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('de-app-praat-met-je-eigen-kompas-server-over-tai', lang)}</Txt>
        <Field label={t('server-url', lang)} value="https://kompas.tail4f2a.ts.net" readOnly ltr />
        <Field label={t('api-sleutel', lang)} value="kp_••••••••••••••••7c1e" readOnly ltr />
        <StatusCard
          variant="card"
          style={{ marginTop: 16 }}
          title={t('verbinding', lang)}
          chip={{ label: t('ok-42-ms', lang), status: 'fine' }}
          meta={t('kompas-api-0-8-laatste-sync-14-02', lang)}
        />
        <Button
          label={t('test-verbinding', lang)}
          variant="secondary"
          style={{ marginTop: 20 }}
          onPress={() => showToast(t('verbinding-ok-42-ms', lang))}
        />
      </ScrollView>
    </View>
  );
}

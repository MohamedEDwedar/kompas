import { useState } from 'react';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Switch } from '@/components/Switch';
import { Button } from '@/components/Button';
import { NotificationCard } from '@/components/NotificationCard';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useNotificationSettings } from '@/hooks/useSettingsDemo';
import { getDb } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { t } from '@/i18n';

// prototype/parts/4-insights-settings.html:256-284, Screen/SettingsNotifications. Quiet hours ("Stille
// uren") is a fixed 22:00-07:00 row that opens the QuietHours sheet; the six kind toggles and the nine
// preview NotificationCards below are demo copy from useNotificationSettings() (D3 Task 2).
export function Notifications() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openSheet, showToast } = useOverlay();
  const model = useNotificationSettings();
  const [kinds, setKinds] = useState(model.kinds);

  const toggleKind = (key: string) => {
    const next = kinds.map((k) => (k.key === key ? { ...k, on: !k.on } : k));
    setKinds(next);
    void setSetting(getDb(), 'notifications.kinds', Object.fromEntries(next.map((k) => [k.key, k.on])));
  };

  return (
    <View testID="screen-settings-notifications" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.push('/settings') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('meldingen', lang)}</Txt>

        <View style={{ marginTop: 16 }}>
          <List card>
            <ListRow title={t('stille-uren', lang)} value="22:00 – 07:00" valueLtr chevron onPress={() => openSheet('quiet')} />
          </List>
        </View>

        <SectionHeader title={t('soorten', lang)} />
        <List card>
          {kinds.map((k) => (
            <Switch key={k.key} label={k.label} value={k.on} onChange={() => toggleKind(k.key)} />
          ))}
        </List>

        <Button
          label={t('demp-24-uur', lang)}
          variant="secondary"
          style={{ marginTop: 24 }}
          onPress={() => {
            void setSetting(getDb(), 'notifications.mutedUntil', new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString());
            // ponytail: the toast text is the prototype's own literal ("Gedempt tot morgen 14:02" —
            // prototype/parts/4-insights-settings.html:272 hardcodes it, not a template), so this stays
            // t(id) rather than a real "muted until <time>" composer; add one with the Phase 6a
            // scheduler, once there's a real expiry to format instead of always "tomorrow 14:02".
            showToast(t('gedempt-tot-morgen-14-02', lang));
          }}
        />

        <SectionHeader title={t('zo-zien-ze-eruit', lang)} />
        {model.previews.map((p, i) => (
          <NotificationCard key={i} app={p.app} title={p.title} body={p.body} action={p.action} />
        ))}
      </ScrollView>
    </View>
  );
}

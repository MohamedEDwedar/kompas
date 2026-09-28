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
import { useNotificationSettings, type NotificationSettingsModel } from '@/hooks/useSettingsDemo';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { muteFor24h, setSetting } from '@/data/repos/settings';
import { requestReschedule } from '@/services/notifications/Scheduler';
import { useClock } from '@/lib/clock';
import { formatTime } from '@/lib/dates';
import { mutedUntil } from '@/i18n/compose';
import { t, localizeText } from '@/i18n';
import { invalidate } from '@/hooks/queryKeys';

// prototype/parts/4-insights-settings.html:256-284, Screen/SettingsNotifications. Quiet hours ("Stille
// uren") opens the QuietHours sheet and shows the stored hours; the six kind toggles read and write
// `notifications.kinds` (Phase 6a's group keys); the nine preview NotificationCards are the prototype's
// static "Zo zien ze eruit" style examples, shown the same in every mode.
export function Notifications() {
  const model = useNotificationSettings();
  // Outside demo the stored settings load first, so the toggles start from what is saved.
  return model ? <NotificationsScreen model={model} /> : null;
}

function NotificationsScreen({ model }: { model: NotificationSettingsModel }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const showToast = useOverlay((s) => s.showToast);
  const queryClient = useQueryClient();
  const [kinds, setKinds] = useState(model.kinds);

  const toggleKind = (key: string) => {
    const next = kinds.map((k) => (k.key === key ? { ...k, on: !k.on } : k));
    setKinds(next);
    void setSetting(getDb(), 'notifications.kinds', Object.fromEntries(next.map((k) => [k.key, k.on]))).then(() => {
      void invalidate(queryClient, 'settings');
      if (!demo) requestReschedule(getDb); // Phase 6a: a switched-off kind leaves the schedule
    });
  };

  return (
    <View testID="screen-settings-notifications" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => router.push('/settings') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('notifications', lang)}</Txt>

        <View style={{ marginTop: 16 }}>
          <List card>
            <ListRow title={t('quiet-hours', lang)} value={localizeText(`${model.quiet.from} – ${model.quiet.to}`, lang)} valueLtr chevron onPress={() => openSheet('quiet')} />
          </List>
        </View>

        <SectionHeader title={t('kinds', lang)} />
        <List card>
          {kinds.map((k) => (
            <Switch key={k.key} label={k.label} value={k.on} onChange={() => toggleKind(k.key)} />
          ))}
        </List>

        <Button
          label={t('mute-24-hours', lang)}
          variant="secondary"
          style={{ marginTop: 24 }}
          onPress={async () => {
            const until = await muteFor24h(getDb(), now);
            if (!demo) requestReschedule(getDb);
            // Demo keeps the prototype's own figure ("Gedempt tot morgen 14:02", the demo's last sync time)
            // rather than the demo clock's 14:10.
            showToast(demo ? t('muted-until-tomorrow-14-02', lang) : mutedUntil(formatTime(until, lang), lang));
          }}
        />

        <SectionHeader title={t('what-they-look-like', lang)} />
        {model.previews.map((p, i) => (
          <NotificationCard key={i} app={p.app} title={p.title} body={p.body} action={p.action} />
        ))}
      </ScrollView>
    </View>
  );
}

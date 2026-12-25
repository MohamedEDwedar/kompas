import { ScrollView, View } from 'react-native';
import { runtime } from '@/platform/runtime';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Chip } from '@/components/Chip';
import { Switch } from '@/components/Switch';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession, persistDemo } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { copyCycleFigures, exportLogToast, useBackgroundSync, useDiagnostics, useNotificationDiagnostics } from '@/hooks/useDiagnostics';
import { log } from '@/lib/log';
import { formatCount } from '@/lib/money';
import { t } from '@/i18n';
import { batteryShortcut } from '@/platform/registry';


// prototype/parts/4-insights-settings.html:286-302, Screen/SettingsDiagnostics.
export function Diagnostics() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const set = useSession((s) => s.set);
  const { color, space, size } = useTheme();
  const showToast = useOverlay((s) => s.showToast);
  const model = useDiagnostics();
  const notif = useNotificationDiagnostics();
  const { model: background, setEnabled: setBackground } = useBackgroundSync();

  async function onToggleDemo(value: boolean) {
    set({ demo: value });
    await persistDemo(value);
    router.replace('/');
  }

  return (
    <View testID="screen-settings-diagnostics" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => goBack(router, '/settings') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('diagnostics', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{model?.requestsToday ?? ''}</Txt>
        {model?.aiCalls ? <Txt style="meta" color={color['ink-2']}>{model.aiCalls}</Txt> : null}
        {model?.aiPerTask ? <Txt style="meta" color={color['ink-2']}>{model.aiPerTask}</Txt> : null}
        {model?.lastSync ? <Txt style="meta" color={color['ink-2']}>{model.lastSync}</Txt> : null}
        <SectionHeader title={t('syncs', lang)} />
        <List card>
          {/* A real database with no sync run yet shows "Nog niets", the prototype's own nothing-yet value. */}
          {model && model.runs.length === 0 && (
            <View style={{ minHeight: size.row, justifyContent: 'center' }}>
              <Txt style="meta" color={color['ink-2']}>{t('nothing-yet', lang)}</Txt>
            </View>
          )}
          {(model?.runs ?? []).map((r, i) => (
            <ListRow
              key={i}
              title={r.job}
              sub={r.sub}
              right={<Chip label={r.status === 'ok' ? t('ok', lang) : t('error', lang)} variant="status" status={r.status === 'ok' ? 'fine' : 'over'} sm />}
            />
          ))}
        </List>
        {/* Phase 9 (F30): the opt-in background sync, real data only (hidden in the prototype's demo frame). */}
        {!demo && background && (background.available ? (
          <>
            <View style={{ marginTop: 16 }}>
              <List card>
                <Switch value={background.enabled} onChange={setBackground} label={t('update-in-the-background', lang)} sub={t('tries-to-update-every-few-hours-the-app-never-re', lang)} />
              </List>
            </View>
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{background.lastRun}</Txt>
            {/* Deferred item 5: Android only, once the background update is on — the system list where Kompas can be
                left out of battery optimisation. */}
            {background.enabled && batteryShortcut().available() && (
              <>
                <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('android-sometimes-delays-background-work-to-save', lang)}</Txt>
                <Button label={t('turn-off-battery-optimisation', lang)} variant="text" style={{ marginTop: 4, alignSelf: 'stretch', width: '100%' }} onPress={() => { void batteryShortcut().open(); }} />
              </>
            )}
          </>
        ) : (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('not-available-on-this-device', lang)}</Txt>
        ))}
        {/* Phase 6a Task 11: real data only — the prototype's reference has no such section. */}
        {!demo && notif && (
          <>
            <SectionHeader title={t('notifications', lang)} />
            <List card>
              <ListRow title={t('permission', lang)} right={<Txt style="meta" color={color['ink-2']}>{notif.permission}</Txt>} />
              <ListRow title={t('scheduled', lang)} right={<Txt style="meta" color={color['ink-2']}>{formatCount(notif.scheduled, { lang })}</Txt>} />
              {notif.next.map((n, i) => <ListRow key={i} title={n.title} sub={n.at} />)}
            </List>
          </>
        )}
        <Button label={t('view-log', lang)} variant="secondary" style={{ marginTop: 24 }} onPress={() => router.push('/settings/diagnostics/log')} />
        <Button
          label={t('export-log', lang)}
          variant="text"
          style={{ marginTop: 8, alignSelf: 'stretch', width: '100%' }}
          onPress={() => { void exportLogToast(demo, lang, showToast); }}
        />
        {/* Real data only (Phase 3): the cycle's engine figures, for a hand check of safe-to-spend. */}
        {!demo && (
          <Button
            label={t('copy-period-figures', lang)}
            variant="text"
            style={{ marginTop: 8, alignSelf: 'stretch', width: '100%' }}
            onPress={() => {
              copyCycleFigures()
                .then(() => showToast(t('period-figures-copied', lang)))
                .catch((e) => { log.error('diagnostics.copy failed', String(e)); showToast(t('couldn-t-save-try-again', lang)); });
            }}
          />
        )}
        {/* Native-only, persisted demo switch (Task 8 context): the prototype's own web reference never
            shows this row, so it renders only off the web platform and doesn't affect the pixel gate. */}
        {!runtime.isWeb && (
          <View style={{ marginTop: 24 }}>
            <List card>
              <Switch value={demo} onChange={onToggleDemo} label={t('demo-data', lang)} />
            </List>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

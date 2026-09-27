import { Platform, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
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
import { getDb } from '@/data/db';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { batteryShortcut } from '@/platform/battery';


// prototype/parts/4-insights-settings.html:286-302, Screen/SettingsDiagnostics.
export function Diagnostics() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const set = useSession((s) => s.set);
  const { color, space, size } = useTheme();
  const { showToast } = useOverlay();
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
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('diagnose', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{model?.requestsToday ?? ''}</Txt>
        {model?.aiCalls ? <Txt style="meta" color={color['ink-2']}>{model.aiCalls}</Txt> : null}
        {model?.aiPerTask ? <Txt style="meta" color={color['ink-2']}>{model.aiPerTask}</Txt> : null}
        {model?.lastSync ? <Txt style="meta" color={color['ink-2']}>{model.lastSync}</Txt> : null}
        <SectionHeader title={t('synchronisaties', lang)} />
        <List card>
          {/* A real database with no sync run yet shows "Nog niets", the prototype's own nothing-yet value. */}
          {model && model.runs.length === 0 && (
            <View style={{ minHeight: size.row, justifyContent: 'center' }}>
              <Txt style="meta" color={color['ink-2']}>{t('nog-niets', lang)}</Txt>
            </View>
          )}
          {(model?.runs ?? []).map((r, i) => (
            <ListRow
              key={i}
              title={r.job}
              sub={r.sub}
              right={<Chip label={r.status === 'ok' ? t('ok', lang) : t('fout', lang)} variant="status" status={r.status === 'ok' ? 'fine' : 'over'} sm />}
            />
          ))}
        </List>
        {/* Phase 9 (F30): the opt-in background sync, real data only (hidden in the prototype's demo frame). */}
        {!demo && background && (background.available ? (
          <>
            <View style={{ marginTop: 16 }}>
              <List card>
                <Switch value={background.enabled} onChange={setBackground} label={t('achtergrond-bijwerken', lang)} sub={t('probeert-elke-paar-uur-bij-te-werken-de-app-reke', lang)} />
              </List>
            </View>
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{background.lastRun}</Txt>
            {/* Deferred item 5: Android only, once the background update is on — the system list where Kompas can be
                left out of battery optimisation. */}
            {background.enabled && batteryShortcut.available() && (
              <>
                <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('android-stelt-achtergrondwerk-soms-uit-om-de-bat', lang)}</Txt>
                <Button label={t('batterijoptimalisatie-uitzetten', lang)} variant="text" style={{ marginTop: 4, alignSelf: 'stretch', width: '100%' }} onPress={() => { void batteryShortcut.open(); }} />
              </>
            )}
          </>
        ) : (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('niet-beschikbaar-op-dit-toestel', lang)}</Txt>
        ))}
        {/* Phase 6a Task 11: real data only — the prototype's reference has no such section. */}
        {!demo && notif && (
          <>
            <SectionHeader title={t('meldingen', lang)} />
            <List card>
              <ListRow title={t('toestemming', lang)} right={<Txt style="meta" color={color['ink-2']}>{notif.permission}</Txt>} />
              <ListRow title={t('gepland', lang)} right={<Txt style="meta" color={color['ink-2']}>{String(notif.scheduled)}</Txt>} />
              {notif.next.map((n, i) => <ListRow key={i} title={n.kind} sub={n.at} />)}
            </List>
          </>
        )}
        <Button label={t('bekijk-logboek', lang)} variant="secondary" style={{ marginTop: 24 }} onPress={() => router.push('/settings/diagnostics/log')} />
        <Button
          label={t('exporteer-logboek', lang)}
          variant="text"
          style={{ marginTop: 8, alignSelf: 'stretch', width: '100%' }}
          onPress={() => { void exportLogToast(demo, lang, showToast); }}
        />
        {/* Real data only (Phase 3): the cycle's engine figures, for a hand check of safe-to-spend. */}
        {!demo && (
          <Button
            label={t('kopieer-periodecijfers', lang)}
            variant="text"
            style={{ marginTop: 8, alignSelf: 'stretch', width: '100%' }}
            onPress={() => {
              copyCycleFigures(getDb(), getClock()())
                .then(() => showToast(t('periodecijfers-gekopieerd', lang)))
                .catch((e) => { log.error('diagnostics.copy failed', String(e)); showToast(t('opslaan-mislukt-probeer-het-opnieuw', lang)); });
            }}
          />
        )}
        {/* Native-only, persisted demo switch (Task 8 context): the prototype's own web reference never
            shows this row, so it renders only off the web platform and doesn't affect the pixel gate. */}
        {Platform.OS !== 'web' && (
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

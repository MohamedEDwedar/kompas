import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Chip } from '@/components/Chip';
import { Button } from '@/components/Button';
import { LogViewer } from '@/components/LogViewer';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { exportLogToast, useLogLines } from '@/hooks/useDiagnostics';
import type { LogFilter } from '@/hooks/settings/diagnostics';
import { t, tr } from '@/i18n';

const FILTERS: { key: LogFilter; label: (lang: 'en' | 'nl' | 'ar') => string }[] = [
  { key: 'all', label: (l) => t('all', l) },
  { key: 'errors', label: (l) => t('errors', l) },
  { key: 'bank', label: (l) => t('bank', l) },
  { key: 'receipts', label: (l) => t('receipts', l) },
  { key: 'ai', label: (l) => tr('AI', l) },
];

// prototype/parts/4c-extra-screens.html:228-246, Screen/SettingsLog.
export function Log() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const demo = useSession((s) => s.demo);
  const showToast = useOverlay((s) => s.showToast);
  const [filter, setFilter] = useState<LogFilter>('all');
  const lines = useLogLines(filter);

  return (
    <View testID="screen-settings-log" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('diagnostics', lang), onPress: () => goBack(router, '/settings/diagnostics') }} />
      {/* Performance A: the log's lines are the scroll container (virtualised); title and filters above, export below. */}
      <LogViewer
        lines={lines}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}
        header={(
          <>
            <Txt style="title" textStyle={{ marginTop: 4 }}>{t('log', lang)}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
              {FILTERS.map((f) => (
                <Chip key={f.key} label={f.label(lang)} variant="filter" pressed={filter === f.key} onPress={() => setFilter(f.key)} />
              ))}
            </View>
          </>
        )}
        empty={<Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('nothing-yet', lang)}</Txt>}
        footer={(
          <Button
            label={t('export-log', lang)}
            variant="secondary"
            style={{ marginTop: 20 }}
            onPress={() => { void exportLogToast(demo, lang, showToast); }}
          />
        )}
      />
    </View>
  );
}

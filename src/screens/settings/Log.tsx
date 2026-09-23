import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Chip } from '@/components/Chip';
import { Button } from '@/components/Button';
import { LogViewer } from '@/components/LogViewer';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useLogLines } from '@/hooks/useDiagnostics';
import type { LogFilter } from '@/hooks/useSettingsDemo';
import { t, tr } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';

const FILTERS: { key: LogFilter; label: (lang: 'en' | 'nl' | 'ar') => string }[] = [
  { key: 'all', label: (l) => t('alles', l) },
  { key: 'errors', label: (l) => t('fouten', l) },
  { key: 'bank', label: (l) => t('bank', l) },
  { key: 'receipts', label: (l) => t('bonnen', l) },
  { key: 'ai', label: (l) => tr('AI', l) },
];

// prototype/parts/4c-extra-screens.html:228-246, Screen/SettingsLog.
export function Log() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const [filter, setFilter] = useState<LogFilter>('all');
  const lines = useLogLines(filter);

  return (
    <View testID="screen-settings-log" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('diagnose', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('logboek', lang)}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          {FILTERS.map((f) => (
            <Chip key={f.key} label={f.label(lang)} variant="filter" pressed={filter === f.key} onPress={() => setFilter(f.key)} />
          ))}
        </View>
        {lines.length ? (
          <LogViewer lines={lines} />
        ) : (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('nog-niets', lang)}</Txt>
        )}
        <Button
          label={t('exporteer-logboek', lang)}
          variant="secondary"
          style={{ marginTop: 20 }}
          onPress={() => showToast(t('logboek-ge-xporteerd', lang))}
        />
      </ScrollView>
    </View>
  );
}

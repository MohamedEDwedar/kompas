import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { HealthBlock } from '@/components/HealthBlock';
import { Txt } from '@/components/primitives/Txt';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useHealth } from '@/hooks/useHealth';
import { t } from '@/i18n';

// prototype/parts/4-insights-settings.html:63-70 `Screen/InsightsHealth`.
export function InsightsHealth() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { data: cards } = useHealth();

  if (!cards) return null;

  return (
    <View testID="screen-insights-health" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('inzicht', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('gezondheid', lang)}</Txt>
        {cards.map((c) => (
          <HealthBlock key={c.label} value={c.value} glyph={c.glyph} tone={c.tone} title={c.label} meaning={c.meaning} points={c.series} color={categoryColor(c.colorKey)} />
        ))}
      </ScrollView>
    </View>
  );
}

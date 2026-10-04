import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { HealthBlock } from '@/components/HealthBlock';
import { HealthEmpty } from '@/components/HealthEmpty';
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
  const { data } = useHealth();

  if (!data) return null;
  const { cards, empty } = data;

  return (
    <View testID={empty === 'payday' ? 'screen-insights-health-nopayday' : empty === 'data' ? 'screen-insights-health-empty' : 'screen-insights-health'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('insights', lang), onPress: () => goBack(router, '/insights') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('health', lang)}</Txt>
        {empty && <HealthEmpty reason={empty} screen />}
        {cards.map((c) => (
          <HealthBlock key={c.label} value={c.value} glyph={c.glyph} tone={c.tone} title={c.label} meaning={c.meaning} points={c.series} color={categoryColor(c.colorKey)} />
        ))}
      </ScrollView>
    </View>
  );
}

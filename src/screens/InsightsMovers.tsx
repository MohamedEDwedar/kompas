import { goBack } from '@/navigation/goBack';
import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { MoverRow } from '@/components/MoverRow';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useMovers, type MoverRowModel } from '@/hooks/useMovers';
import { t } from '@/i18n';

export function InsightsMovers() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { data: m } = useMovers();

  const back = useMemo(() => ({ label: t('insights', lang), onPress: () => goBack(router, '/insights') }), [lang, router]);

  if (!m) return null;

  const row = (r: MoverRowModel) => <MoverRow key={r.name} name={r.name} category={r.category} deltaCents={r.deltaCents} color={categoryColor(r.colorKey)} />;

  return (
    <View testID="screen-insights-movers" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={back} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('movers-up-and-down', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{m.rangeLabel}</Txt>

        <SectionHeader title={t('spent-more', lang)} />
        <List card>{m.up.map(row)}</List>

        <SectionHeader title={t('spent-less', lang)} />
        <List card>{m.down.map(row)}</List>
      </ScrollView>
    </View>
  );
}

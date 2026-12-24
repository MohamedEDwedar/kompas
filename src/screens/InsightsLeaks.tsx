import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { List } from '@/components/List';
import { LeakRow } from '@/components/LeakRow';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useLeaks } from '@/hooks/useLeaks';
import { t } from '@/i18n';
import { leaksIntro, leaksRule } from '@/i18n/compose';
import { MIN_HABIT_VISITS, MIN_LEAK_VISITS, SMALL_TREAT_CENTS } from '@/engine/leaks';
import { formatCents } from '@/lib/money';

// prototype/parts/4-insights-settings.html:53-61 `Screen/InsightsLeaks`.
export function InsightsLeaks() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const { data: model } = useLeaks();

  if (!model) return null;

  return (
    <View testID="screen-insights-leaks" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('money', lang), onPress: () => goBack(router, '/money') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('leaks', lang)}</Txt>
        {/* The demo keeps the prototype's literal; outside demo the intro is composed over the real total. */}
        <Txt color={color['ink-2']} textStyle={{ marginTop: 8 }}>{demo ? t('small-frequently-recurring-expenses-eur-214-toge', lang) : leaksIntro(formatCents(model.totalCents, { lang, whole: true }), lang)}</Txt>
        <Txt color={color['ink-2']} textStyle={{ marginTop: 8 }}>{leaksRule(MIN_LEAK_VISITS, SMALL_TREAT_CENTS, MIN_HABIT_VISITS, lang)}</Txt>
        <View style={{ marginTop: 16 }}>
          {model.rows.length === 0 ? (
            <Txt style="meta" color={color['ink-2']}>{t('nothing-yet', lang)}</Txt>
          ) : (
            <List card>
              {model.rows.map((l) => (
                <LeakRow key={l.key} name={l.name} meta={l.meta} totalCents={l.totalCents} series={l.series} colorKey={l.colorKey} />
              ))}
            </List>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

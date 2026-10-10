import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Banner } from '@/components/Banner';
import { SectionHeader } from '@/components/SectionHeader';
import { AspspPicker } from '@/components/AspspPicker';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { aspspList } from '@/hooks/settings/aspsps';

// prototype/parts/4-insights-settings.html Screen/SettingsImport: what an import does, the 3-month advice, and Bank
// connect's banks (plus "Other bank"); a bank opens its download steps (ImportBank).
export function Import() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const banks = [...aspspList([]), { id: 'other', name: t('other-bank', lang), tileColor: categoryColor(CATEGORY_KEY.other) }];
  return (
    <View testID="screen-settings-import" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('sources', lang), onPress: () => goBack(router, '/settings/sources') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('statement-import', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('kompas-reads-your-transactions-from-a-statement-', lang)}</Txt>
        <Banner title={t('import-at-least-3-months', lang)} sub={t('with-3-months-or-more-kompas-can-tell-your-incom', lang)} actions={[]} />
        <SectionHeader title={t('your-bank', lang)} />
        <AspspPicker banks={banks} onPick={(id) => router.push(`/settings/sources/import/${id}`)} />
      </ScrollView>
    </View>
  );
}

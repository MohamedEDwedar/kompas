import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useBanks } from '@/hooks/settings/banks';
import { t } from '@/i18n';

// prototype/parts/4c-extra-screens.html:126-139, Screen/SettingsBanks.
export function Banks() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space, size } = useTheme();
  const model = useBanks();
  if (!model) return null;
  const { summary, connections } = model;

  return (
    <View testID="screen-settings-banks" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('sources', lang), onPress: () => goBack(router, '/settings/sources') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('banks', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{summary}</Txt>

        <View style={{ marginTop: 16 }}>
          <List card>
            {/* A real database with no bank and no imported account: the prototype's "Nog niets" row. */}
            {connections.length === 0 && (
              <View style={{ minHeight: size.row, justifyContent: 'center' }}>
                <Txt style="meta" color={color['ink-2']}>{t('nothing-yet', lang)}</Txt>
              </View>
            )}
            {connections.map((c) => (
              <ListRow
                key={c.id}
                title={c.name}
                tile={{ icon: c.icon, color: c.tileColor }}
                chip={c.status ? { label: c.status.label, status: c.status.tone } : undefined}
                sub={c.sub}
                two
                chevron
                onPress={c.route ? () => router.push(c.route as never) : undefined}
              />
            ))}
          </List>
        </View>

        <Button label={t('add-bank', lang)} variant="primary" style={{ marginTop: 20 }} onPress={() => router.push('/settings/sources/banks/add')} />
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
          {t('you-sign-in-at-your-bank-kompas-only-sees-the-ac', lang)}
        </Txt>
      </ScrollView>
    </View>
  );
}

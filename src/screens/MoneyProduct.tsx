import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { TabScreen } from '@/components/TabScreen';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { Avatar } from '@/components/Avatar';
import { MoneyText } from '@/components/MoneyText';
import { RowChevron } from '@/components/Icon';
import { Sparkline } from '@/components/charts/Sparkline';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { useTheme, categoryColor } from '@/lib/theme';
import { goBack } from '@/navigation/goBack';
import { useSession } from '@/state/session';
import { useProductPrices, type ProductShop } from '@/hooks/useProductPrices';
import { storeHref } from '@/hooks/useStores';
import { t } from '@/i18n';

// prototype `money-product` and `money-product-empty`: one product's price in each shop, over time, and how often it is bought.
export function MoneyProduct() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { color, size } = useTheme();
  // expo-router decodes the parameter itself (in its path parser, and useLocalSearchParams again, which productHref allows
  // for): decoding here would change a name that holds a percent sign.
  const { key } = useLocalSearchParams<{ key: string }>();
  const { data: m } = useProductPrices(key);

  const row = { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8 } as const;
  const name = (s: ProductShop) => <Txt weight="500" numberOfLines={1}>{s.name}</Txt>;

  return (
    <TabScreen testID={state ? `screen-money-product-${state}` : 'screen-money-product'} title={m?.title ?? ''} back={{ label: t('money', lang), onPress: () => goBack(router, '/money') }}>
      {m && (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginTop: 4 }}>
            <Txt style="title" textStyle={{ flexShrink: 1 }}>{m.title}</Txt>
            {m.categoryKey && m.categoryLabel ? <Chip sm variant="category" categoryKey={m.categoryKey} label={m.categoryLabel} /> : null}
          </View>
          {m.shops.length === 0 ? (
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('no-prices-yet-they-appear-when-a-receipt-lists-t', lang)}</Txt>
          ) : (
            <>
              <SectionHeader title={t('price-per-shop', lang)} />
              <List card>
                {m.shops.map((s) => (
                  <Press key={s.key} onPress={() => router.push(storeHref(s.key))} style={{ width: '100%' }}>
                    <View style={row}>
                      <Avatar initials={s.badge} categoryKey={s.colorKey} tile />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        {name(s)}
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
                          <Txt style="meta" color={color['ink-2']}>{s.dateLabel}</Txt>
                          {s.cheapest && <Chip sm brand label={t('cheapest-now', lang)} />}
                        </View>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <MoneyText cents={s.cents} />
                        {s.unitLabel && <Txt style="meta" color={color['ink-2']}>{s.unitLabel}</Txt>}
                      </View>
                      <RowChevron />
                    </View>
                  </Press>
                ))}
              </List>
              <SectionHeader title={t('price-over-time', lang)} />
              <List card>
                {m.shops.map((s) => (
                  <View key={s.key} style={row}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      {name(s)}
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
                        <Txt style="meta" color={color['ink-2']}>{s.fromMonth}</Txt>
                        <MoneyText cents={s.fromCents} size="meta" color={color['ink-2']} />
                      </View>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <MoneyText cents={s.cents} />
                      <Sparkline points={s.points} width={80} height={28} color={categoryColor(s.colorKey)} />
                    </View>
                  </View>
                ))}
              </List>
            </>
          )}
          {m.boughtLabel && (
            <Card style={{ marginTop: 16 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48 }}>
                <Txt>{t('bought', lang)}</Txt>
                <Txt style="meta" color={color['ink-2']}>{m.boughtLabel}</Txt>
              </View>
            </Card>
          )}
        </>
      )}
    </TabScreen>
  );
}

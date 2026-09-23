import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { RowChevron } from '@/components/Icon';
import { MoneyText } from '@/components/MoneyText';
import { List } from '@/components/List';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useWishlist, type WishlistItemModel } from '@/hooks/useWishlist';
import { t } from '@/i18n';

// prototype/parts/3-scan-plan.html:232-233 `.row.two` — no avatar/tile, so this is a local row rather
// than ListRow (whose `sub` is always ink-2; here the "beslis nu" line needs the tone colour).
function WishlistRow({ item, onPress }: { item: WishlistItemModel; onPress: () => void }) {
  const { color, size } = useTheme();
  return (
    <Press onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500" numberOfLines={1}>{item.label}</Txt>
        <Txt style="meta" color={color[item.status.tone]} textStyle={{ marginTop: 2 }}>{item.status.text}</Txt>
      </View>
      <MoneyText cents={item.amountCents} size="m" />
      <RowChevron />
    </Press>
  );
}

export function PlanWishlist() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openSheet } = useOverlay();
  const { data: model } = useWishlist();

  if (!model) return null;

  return (
    <View testID="screen-plan-wishlist" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('wensenlijst', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>
        <View style={{ marginTop: 20 }}>
          <List card>
            {model.items.map((item) => (
              <WishlistRow key={item.id} item={item} onPress={() => openSheet('decide', { label: item.label, amountCents: item.amountCents })} />
            ))}
          </List>
        </View>
      </ScrollView>
    </View>
  );
}

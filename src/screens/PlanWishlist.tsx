import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { Icon, RowChevron } from '@/components/Icon';
import { PrivateChip, SharedMarker } from '@/components/SharedMarker';
import { MoneyText } from '@/components/MoneyText';
import { List } from '@/components/List';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useWishlist, type WishlistItemModel } from '@/hooks/useWishlist';
import { t } from '@/i18n';
import { sharedWithNames } from '@/i18n/compose';

// prototype/parts/3-scan-plan.html:232-233 `.row.two` — no avatar/tile, so this is a local row rather
// than ListRow (whose `sub` is always ink-2; here the "beslis nu" line needs the tone colour).
function WishlistRow({ item, onPress }: { item: WishlistItemModel; onPress: () => void }) {
  const { color, size } = useTheme();
  return (
    <Press onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {item.priv ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{item.label}</Txt>
            <PrivateChip />
          </View>
        ) : <Txt weight="500" numberOfLines={1}>{item.label}</Txt>}
        {item.marker ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
            <Txt style="meta" color={color[item.status!.tone]}>{item.status!.text}</Txt>
            <SharedMarker m={item.marker} />
          </View>
        ) : <Txt style="meta" color={color[item.status!.tone]} textStyle={{ marginTop: 2 }}>{item.status!.text}</Txt>}
      </View>
      <MoneyText cents={item.amountCents} size="m" />
      <RowChevron />
    </Press>
  );
}

export function PlanWishlist() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const { data: model } = useWishlist();

  if (!model) return null;

  return (
    <View testID={`screen-plan-wishlist${demo && state === 'shared' ? '-shared' : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => goBack(router, '/plan') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('wishes', lang)}</Txt>
        {model.sharedWith ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="users" size={14} color={color['ink-2']} />
            <Txt style="meta" color={color['ink-2']}>{t('shared-with', lang)}</Txt>
            <Txt style="meta" color={color['ink-2']}>·</Txt>
            <Txt style="meta" color={color['ink-2']}>{sharedWithNames(model.sharedWith, lang)}</Txt>
          </View>
        ) : <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>}
        <View style={{ marginTop: 20 }}>
          <List card>
            {model.items.map((item) => (
              <WishlistRow key={item.id} item={item} onPress={() => {
                const decide = { ...item.decide, label: item.label };
                // A shared or private wish opens its sharing sheet (the frame); "Edit" there goes on to Decide.
                if (item.marker || item.priv) openSheet('share-item', { type: 'wish', localId: item.id, edit: { sheet: 'decide', props: decide } });
                else openSheet('decide', decide);
              }} />
            ))}
          </List>
        </View>
      </ScrollView>
    </View>
  );
}

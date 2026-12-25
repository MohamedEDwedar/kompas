import { useMemo } from 'react';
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
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { wishStatus } from '@/hooks/affordLines';
import { useAffordView } from '@/hooks/useAfford';
import { useWishlist, type WishlistItemModel } from '@/hooks/useWishlist';
import { t } from '@/i18n';
import { sharedWithNames } from '@/i18n/compose';

const FRAMES = ['shared', 'saving', 'empty'];

// `.row.two` without a tile (prototype plan-screens.html Screen/PlanWishlist): a local row rather than ListRow, whose second line is always ink-2.
function WishlistRow({ item, status, onPress }: { item: WishlistItemModel; status: ReturnType<typeof wishStatus>; onPress: () => void }) {
  const { color, size } = useTheme();
  return (
    <Press onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{item.label}</Txt>
          {item.priv && <PrivateChip />}
        </View>
        {(status || item.marker) && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
            {status && <Txt style="meta" color={color[status.tone]}>{status.text}</Txt>}
            {item.marker && <SharedMarker m={item.marker} />}
          </View>
        )}
      </View>
      <MoneyText cents={item.amountCents} size="m" />
      <RowChevron />
    </Press>
  );
}

/** Screen/PlanWishlist (UI spec 5.11): the wishes, each with what "Can I afford it?" says of it today. Without an answer a wish has no such line. */
export function PlanWishlist() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const { data: model } = useWishlist();
  const { view } = useAffordView(null);
  const statuses = useMemo(() => (model && view?.ready ? model.items.map((x) => wishStatus(x.decide, view, lang)) : []), [model, view, lang]);

  if (!model) return null;
  const afford = { label: t('can-i-afford-it', lang), onPress: () => openSheet('afford') };

  return (
    <View testID={`screen-plan-wishlist${demo && state && FRAMES.includes(state) ? `-${state}` : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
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
        ) : model.items.length > 0 && <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>}
        {model.items.length === 0 ? <EmptyState icon="bookmark" text={t('nothing-saved-yet-check-what-you-want-to-buy-and', lang)} action={{ ...afford, primary: true }} /> : (
          <>
            <View style={{ marginTop: 20 }}>
              <List card>
                {model.items.map((item, k) => (
                  <WishlistRow key={item.id} item={item} status={statuses[k] ?? null} onPress={() => {
                    const decide = { ...item.decide, label: item.label };
                    // A shared or private wish opens its sharing sheet (the frame); "Edit" there goes on to Decide.
                    if (item.marker || item.priv) openSheet('share-item', { type: 'wish', localId: item.id, edit: { sheet: 'decide', props: decide } });
                    else openSheet('decide', decide);
                  }} />
                ))}
              </List>
            </View>
            <Button {...afford} variant="secondary" icon="scale" style={{ marginTop: 16 }} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

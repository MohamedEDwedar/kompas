import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { memo, useCallback, useMemo } from 'react';
import { useRouter, type Href } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { SectionList, View, type SectionListRenderItem } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { RowChevron } from '@/components/Icon';
import { Avatar } from '@/components/Avatar';
import { Chip } from '@/components/Chip';
import { PrivateChip, SharedMarker } from '@/components/SharedMarker';
import { MoneyText } from '@/components/MoneyText';
import { LiabilityCard } from '@/components/LiabilityCard';
import { SectionHeader } from '@/components/SectionHeader';
import { ListRow } from '@/components/ListRow';
import { ListSlice } from '@/components/List';
import { Card } from '@/components/Card';
import { Button } from '@/components/Button';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useLiabilities, type LiabilityPurchaseModel } from '@/hooks/useLiabilities';
import { t } from '@/i18n';

// prototype/parts/4b-extra-screens.html:226-228 `.row.two` — chip sits inline in `l1` next to the name
// (ListRow's `title` is a bare string), and only bol.com's row is a real link, so this is a local row.
const PurchaseRow = memo(function PurchaseRow({ p, onPress }: { p: LiabilityPurchaseModel; onPress?: () => void }) {
  const { color, size } = useTheme();
  const lang = useSession((s) => s.lang);
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <Avatar initials={p.initials} categoryKey={p.categoryKey} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" textStyle={{ flexShrink: 1 }}>{p.name}</Txt>
          {p.chip === 'e-mail' && <Chip label={t('e-mail', lang)} sm />}
          {p.chip === 'unknown' && <Chip label="?" sm />}
          {p.priv && <PrivateChip />}
        </View>
        {/* prototype/parts/1-head.html:222 `.row .main .l2{flex-wrap:wrap}` — wraps to a second line
            rather than truncating (`.row.two`'s 64px min-height already allows for it). */}
        {p.marker ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
            <Txt style="meta" color={color['ink-2']}>{p.note}</Txt>
            <SharedMarker m={p.marker} />
          </View>
        ) : <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{p.note}</Txt>}
      </View>
      <MoneyText cents={p.amountCents} size="m" />
      <RowChevron />
    </View>
  );
  return onPress ? <Press onPress={onPress} style={{ width: '100%' }}>{body}</Press> : body;
});

type Other = { key: 'bnpl' | 'ics' };
type Item = { kind: 'purchase'; p: LiabilityPurchaseModel; i: number } | { kind: 'other'; o: Other };
interface Section { key: 'purchases' | 'others'; title: string; data: Item[] }
const OTHERS: Item[] = [{ kind: 'other', o: { key: 'bnpl' } }, { kind: 'other', o: { key: 'ics' } }];

const OtherRow = memo(function OtherRow({ o }: { o: Other }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  return o.key === 'bnpl' ? (
    <ListRow
      title={t('riverty-in3', lang)}
      sub={t('recognised-via-e-mail-once-connected', lang)}
      tile={{ icon: 'chat', color: categoryColor(CATEGORY_KEY.insurance) }}
      right={
        <Press onPress={() => router.push('/settings/sources/email')}>
          <Txt weight="500" color={color.brand}>{t('connect-e-mail', lang)}</Txt>
        </Press>
      }
    />
  ) : (
    <ListRow
      title={t('ics-credit-card', lang)}
      sub={t('import-monthly-statement', lang)}
      tile={{ icon: 'upload', color: categoryColor(CATEGORY_KEY.other) }}
      chevron
      onPress={() => router.push('/settings/sources/import')}
    />
  );
});

// Performance A: the purchases (every pay-later purchase ever made, paid off or not) are a virtualised list; the
// liability cards above them are the list's header.
export function PlanLiabilities() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { data: model } = useLiabilities();

  const sections = useMemo<Section[]>(() => [
    { key: 'purchases', title: t('receipts', lang), data: (model?.purchases ?? []).map((p, i): Item => ({ kind: 'purchase', p, i })) },
    { key: 'others', title: t('other-providers', lang), data: OTHERS },
  ], [model, lang]);
  // A mail order is a receipt (its sharing sheet, Edit goes to the receipt); a hand-added purchase is edited here; a bank-only payment gets a shop assigned.
  const pressPurchase = useCallback((p: LiabilityPurchaseModel) => (
    p.receiptId != null ? () => openSheet('share-item', { type: 'receipt', localId: p.receiptId, edit: p.route ? { route: p.route } : p.assign ? { sheet: 'purchase-assign', props: p.assign } : undefined })
    : p.route ? () => router.push(p.route as Href)
    : p.assign ? () => openSheet('purchase-assign', p.assign!)
    : p.liabilityPurchaseId != null ? () => openSheet('purchase-edit', { liabilityPurchaseId: p.liabilityPurchaseId, merchant: p.name, amountCents: p.amountCents, plan: p.plan, categoryKey: p.categoryKey })
    : undefined), [router, openSheet]);
  const renderItem = useCallback<SectionListRenderItem<Item, Section>>(({ item, index, section }) => (
    <ListSlice index={index} count={section.data.length}>
      {item.kind === 'purchase' ? <PurchaseRow p={item.p} onPress={pressPurchase(item.p)} /> : <OtherRow o={item.o} />}
    </ListSlice>
  ), [pressPurchase]);
  const renderSectionHeader = useCallback(({ section }: { section: Section }) => <SectionHeader title={section.title} />, []);
  // A section without rows still draws its (empty) card, as the List did.
  const shared = (model?.purchases ?? []).some((p) => p.marker || p.priv);
  const renderSectionFooter = useCallback(({ section }: { section: Section }) => (section.data.length ? (section.key === 'purchases' && shared ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('a-shared-receipt-shows-its-shop-date-amount-cate', lang)}</Txt> : null) : <Card><View /></Card>), [shared, color, lang]);

  if (!model) return null;

  return (
    <View testID={`screen-plan-liabilities${demo && (state === 'shared' || state === 'unknown') ? `-${state}` : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => goBack(router, '/plan') }} right={<Button label={t('add-provider', lang)} variant="text" onPress={() => openSheet('liability-add')} />} />
      <SectionList<Item, Section>
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={(
          <>
            <Txt style="title" textStyle={{ marginTop: 4 }}>{t('outstanding', lang)}</Txt>
            {/* The total and the link open its explanation; with no balance known there is nothing to explain. */}
            {model.liabilities.some((l) => !l.balanceUnknown) ? (
              <Press onPress={() => openSheet('explain', { kind: 'outstanding' })} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
                <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>
                <Txt style="meta" weight="500" color={color.brand} textStyle={{ marginTop: 4 }}>{t('how-is-this-calculated', lang)}</Txt>
              </Press>
            ) : <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>}
            {model.liabilities.map((l) => (
              <LiabilityCard
                key={l.id}
                name={l.label}
                initials={l.initials}
                sourcesLabel={l.sourcesLabel}
                outstandingCents={l.outstandingCents}
                balanceUnknown={l.balanceUnknown}
                next={l.next}
                last={l.last}
                onAdjust={() => openSheet('liability', demo ? undefined : l.edit)}
                onAddPurchase={() => openSheet('purchase')}
              />
            ))}
          </>
        )}
        sections={sections}
        keyExtractor={(item) => (item.kind === 'purchase' ? `p${item.i}` : item.o.key)}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        renderSectionFooter={renderSectionFooter}
        initialNumToRender={16}
        windowSize={11}
      />
    </View>
  );
}

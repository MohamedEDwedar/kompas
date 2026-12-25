import { useEffect } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { TabScreen } from '@/components/TabScreen';
import { PeriodPicker } from '@/components/PeriodPicker';
import { SectionHeader } from '@/components/SectionHeader';
import { EmptyState } from '@/components/EmptyState';
import { List } from '@/components/List';
import { LeakRow } from '@/components/LeakRow';
import { RankedRow } from '@/components/RankedRow';
import { Narration } from '@/components/Narration';
import { ShareNote } from '@/components/ShareNote';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { goBack } from '@/navigation/goBack';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useChanged, type ChangedViewRow } from '@/hooks/useChanged';
import { useNarration } from '@/hooks/useNarration';
import { useResolvedPeriod } from '@/hooks/useResolvedPeriod';
import { storeHref } from '@/hooks/useStores';
import { productHref } from '@/navigation/productHref';
import { t } from '@/i18n';

// prototype `money-changed` and `money-changed-empty`: leaks, what rose, and each category against the last period.
// Every list is short (ranked leaks, five risers of each kind, the categories), so the page scrolls as a whole.
export function MoneyChanged() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  // `at`: the chosen period as soon as it is chosen, for the arrows; the name, note and summary follow the rows.
  const { data: at, label, prev, next, openLink } = useResolvedPeriod();
  // An alert's link names its period (`?period=2026-07-24`, `?period=current`). It is taken once the periods are known, then
  // cleared (as Agenda's `filter` is): a later choice stands, and the same link works again.
  const { period: link } = useLocalSearchParams<{ period?: string }>();
  const known = !!at;
  useEffect(() => {
    if (!link || !known) return;
    openLink(String(link));
    router.setParams({ period: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link, known, router]);
  const openSheet = useOverlay((s) => s.openSheet);
  const { data: model } = useChanged();
  const { data: narration } = useNarration(!link);

  const go = (route: string) => router.push(route as Href);
  const openLeak = (r: ChangedViewRow) => (r.storeKey ? router.push(storeHref(r.storeKey)) : go('/money/receipts'));
  const openProduct = (r: ChangedViewRow) => (r.opensCategory ? go(`/money/category/${r.categoryKey}`) : router.push(productHref(r.key)));

  const shops = model?.rising.filter((r) => r.kind === 'shop') ?? [];
  const products = model?.rising.filter((r) => r.kind === 'product') ?? [];
  const nothing = !!model && !model.leaks.length && !model.rising.length && !model.compare.length;
  // The summary is about the current period: under an earlier one or a custom range it would describe other days.
  // Demo keeps the frame's paragraph; real data shows the model's checked narration, or no section.
  const summary = !model?.period.current ? null
    : demo ? { chip: t('looked-up-period-summary-movers-patterns', lang), text: t('your-variable-spending-was-eur-642-70-eur-60-mor', lang) }
    : narration ?? null;

  const kicker = (id: string) => <Txt style="kicker" color={color['ink-2']} textStyle={{ marginBottom: 8, marginHorizontal: 4 }}>{t(id, lang)}</Txt>;
  const tag = (r: ChangedViewRow) => (r.categoryKey && r.categoryLabel ? { label: r.categoryLabel, categoryKey: r.categoryKey } : undefined);

  return (
    <TabScreen testID={state ? `screen-money-changed-${state}` : 'screen-money-changed'} title={t('what-changed', lang)} back={{ label: t('money', lang), onPress: () => goBack(router, '/money') }}>
      {/* 12 to the picker in the frame, where the margins collapse: 8 here and the picker's own 4. */}
      <Txt style="title" textStyle={{ marginTop: 4, marginBottom: 8 }}>{t('what-changed', lang)}</Txt>
      <PeriodPicker label={model?.period.label ?? label} note={model?.compareNote} canPrev={!!at?.canPrev} canNext={!!at?.canNext} onPrev={prev} onNext={next} onOpen={() => openSheet('period')} />
      {nothing ? (
        <EmptyState icon="trend" text={t('nothing-changed-this-period', lang)} paddingTop={72} action={{ label: t('to-transactions', lang), onPress: () => go('/money/transactions') }} />
      ) : model ? (
        <>
          {model.shares && <ShareNote centred text={t('categories-count-your-share-shops-and-products-s', lang)} />}
          {model.leaks.length > 0 && (
            <>
              <SectionHeader title={t('leaks', lang)} />
              <List card>
                {model.leaks.map((r) => (
                  <LeakRow key={r.id} name={r.name} badge={r.reason === 'receipt-kinds' ? null : r.badge} meta={r.meta} why={r.why} totalCents={r.cents} series={r.series ?? []} colorKey={r.colorKey!} onPress={() => openLeak(r)} />
                ))}
              </List>
              <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 10, marginHorizontal: 4 }}>{model.leaksRule}</Txt>
            </>
          )}
          {model.rising.length > 0 && <SectionHeader title={t('rising-2', lang)} />}
          {shops.length > 0 && (
            <>
              {kicker('shops')}
              <List card>
                {shops.map((r) => <RankedRow key={r.id} name={r.name} avatarInitials={r.badge} avatarKey={r.categoryKey ?? undefined} avatarTile tag={tag(r)} amountCents={r.cents} deltaCents={r.deltaCents!} onPress={() => router.push(storeHref(r.storeKey!))} />)}
              </List>
            </>
          )}
          {products.length > 0 && (
            <View style={{ marginTop: shops.length ? 16 : 0 }}>
              {kicker('products')}
              <List card>
                {products.map((r) => <RankedRow key={r.id} name={r.name} tag={tag(r)} sub={r.meta ?? undefined} amountCents={r.cents} deltaCents={r.deltaCents!} onPress={() => openProduct(r)} />)}
              </List>
            </View>
          )}
          {model.compare.length > 0 && (
            <>
              <SectionHeader title={t('compare', lang)} />
              <List card>
                {model.compare.map((r) => <RankedRow key={r.id} name={r.name} before={{ label: t('last-period', lang), cents: r.beforeCents! }} amountCents={r.cents} deltaCents={r.deltaCents!} onPress={() => go(`/money/category/${r.key}`)} />)}
              </List>
            </>
          )}
          {summary && (
            <>
              <SectionHeader title={t('where-did-the-money-go', lang)} />
              <Narration toolChip={summary.chip} text={summary.text} />
            </>
          )}
        </>
      ) : null}
    </TabScreen>
  );
}

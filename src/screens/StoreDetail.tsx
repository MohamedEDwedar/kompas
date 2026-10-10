import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { DataText } from '@/components/primitives/DataText';
import { useCallback, useMemo, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { SectionList, View, type SectionListRenderItem } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { NotFound } from '@/components/NotFound';
import { CardBackdrop, CARD_PAD } from '@/components/CardBackdrop';
import { StoreFigure } from '@/components/StoreFigure';
import { StoreSuggestion } from '@/components/StoreSuggestion';
import { StorePurchaseRow, PURCHASE_ROW_HEIGHT } from '@/components/StorePurchaseRow';
import { Chip } from '@/components/Chip';
import { SharedMarker } from '@/components/SharedMarker';
import { periodOptions } from '@/components/sheets/TxFilter';
import { useClock } from '@/lib/clock';
import type { TxPeriod } from '@/engine/cycle';
import { Txt } from '@/components/primitives/Txt';
import { RowChevron } from '@/components/Icon';
import { LtrText } from '@/components/primitives/LtrText';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useAnswerSuggestion, useStoreDetail, useStoreInsight, type MonthView, type PurchaseRowView, type StoreDetailView } from '@/hooks/useStoreDetail';
import { t } from '@/i18n';

// prototype/parts/4b-extra-screens.html Screen/StoreDetail (stores spec §3.2). The header block (the name, StoreFigure,
// the insight line, the AI's open questions, Outstanding), then the purchases by month as one virtualised SectionList
// (stable keys, rows of one height, memoised; each month's card drawn once behind its rows), at most 100 rows a month
// until "Show more", then Often bought, Names and the actions. Every text comes in made (useStoreDetail).
const MONTH_CAP = 100;
const NAMES_SHOWN = 3;
type Section = { key: string; head: string; total: string; data: PurchaseRowView[]; more: number };

export function StoreDetail({ storeKey }: { storeKey: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  const [period, setPeriod] = useState<TxPeriod>('all');
  const view = useStoreDetail(storeKey, period);
  const now = useClock();
  const openSheet = useOverlay((s) => s.openSheet);
  const insight = useStoreInsight(storeKey, view);
  const answer = useAnswerSuggestion(view?.key ?? storeKey);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState<Record<string, number>>({});
  const [namesOpen, setNamesOpen] = useState(false);
  const open = useCallback((href: Href) => router.push(href), [router]);
  const back = useMemo(() => ({ label: t('shops', lang), onPress: () => goBack(router, '/shopping/shops') }), [lang, router]);

  const sections = useMemo(() => monthSections(view?.months ?? [], shown), [view, shown]);
  const showMore = useCallback((key: string) => setShown((s) => ({ ...s, [key]: (s[key] ?? MONTH_CAP) + MONTH_CAP })), []);
  const renderItem: SectionListRenderItem<PurchaseRowView, Section> = useCallback(
    ({ item, index }) => <View style={{ paddingHorizontal: 16 }}><StorePurchaseRow row={item} first={index === 0} onOpen={open} /></View>, [open]);
  const renderSectionHeader = useCallback(({ section }: { section: Section }) => (
    <View>
      {/* prototype `.day-head` (13/24, 500, ink-2, padding 20 4 8; the first right under its section header). */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, paddingTop: section.key === sections[0]?.key ? 0 : 20, paddingBottom: 8 }}>
        <Txt weight="500" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 24 }}>{section.head}</Txt>
        <LtrText weight="500" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 24 }}>{section.total}</LtrText>
      </View>
      <CardBackdrop marginTop={0} height={2 * CARD_PAD + section.data.length * PURCHASE_ROW_HEIGHT} />
    </View>
  ), [color, sections]);
  const renderSectionFooter = useCallback(({ section }: { section: Section }) => <MonthFooter more={section.more} onPress={() => showMore(section.key)} />, [showMore]);

  if (view === undefined) return null; // still loading
  if (view === null) {
    return <NotFound testID="screen-store-detail" back={back} icon="store" text={t('no-shop-found', lang)} action={{ label: t('shops', lang), onPress: () => router.push('/shopping/shops') }} />;
  }
  const suggestions = view.suggestions.filter((s) => !answered.has(s.otherKey));
  const onAnswer = (otherKey: string, same: boolean) => {
    setAnswered((a) => new Set([...a, otherKey]));
    answer.mutate({ otherKey, same });
  };

  // The chip and the figure's kicker follow the pick at once, not the query that is still loading.
  const periodLabel = periodOptions(view.payday, now, lang, { months: 24 }).find((o) => o.key === period)?.label ?? t('everything', lang);
  const header = (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
        <Avatar tile initials={view.badge} categoryKey={view.categoryKey} neutral={color['ink-3']} />
        <DataText block testID="store-title" style="title" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{view.name}</DataText>
      </View>
      <View testID="store-section-figure"><StoreFigure kicker={period !== 'all' ? periodLabel : undefined} amount={period !== 'all' ? view.periodAmount : view.cycleAmount} meta={view.yearMeta} bars={view.bars} categoryKey={view.categoryKey} /></View>
      <View style={{ flexDirection: 'row', marginTop: 12 }}>
        <Chip variant="filter" iconEnd="chev-d" pressed={period !== 'all'} label={periodLabel}
          onPress={() => openSheet('tx-filter', { title: t('period', lang), options: periodOptions(view.payday, now, lang, { months: 24 }), selected: period, onPick: (k: string) => setPeriod(k as TxPeriod) })} />
      </View>
      {insight ? <View testID="store-section-insight"><Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{insight}</Txt></View> : null}
      {suggestions.length > 0 && (
        <View testID="store-section-suggestion">
          {suggestions.map((s) => <StoreSuggestion key={s.otherKey} question={s.question} onAnswer={(same) => onAnswer(s.otherKey, same)} />)}
        </View>
      )}
      {view.open.length > 0 && (
        <View testID="store-section-open">
          <SectionHeader title={t('outstanding', lang)} />
          <List card>
            {view.open.map((o) => (
              <ListRow key={o.id} two chevron title={o.label} sub={o.sub ?? undefined} tile={{ icon: 'coins', color: categoryColor(CATEGORY_KEY.outstanding) }}
                right={<><LtrText style="amount">{o.amount}</LtrText><RowChevron /></>} onPress={() => router.push('/plan/outstanding')} />
            ))}
          </List>
        </View>
      )}
      <View testID="store-section-purchases"><SectionHeader title={t('transactions', lang)} /></View>
    </View>
  );

  return (
    <View testID={`screen-store-detail${demo && state === 'shared' ? '-shared' : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={back} />
      <SectionList
        testID="store-purchase-list"
        sections={sections}
        keyExtractor={keyOf}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        renderSectionFooter={renderSectionFooter}
        stickySectionHeadersEnabled={false}
        initialNumToRender={14}
        windowSize={7}
        ListHeaderComponent={header}
        ListFooterComponent={<Footer view={view} namesOpen={namesOpen} onToggleNames={() => setNamesOpen((o) => !o)} />}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: space['6'] }}
      />
    </View>
  );
}

const keyOf = (r: PurchaseRowView) => r.id;

/** The months as the list draws them: at most `shown[month]` rows (100 until "Show more"), and how many are left. */
export function monthSections(months: MonthView[], shown: Readonly<Record<string, number>>): Section[] {
  return months.map((m) => {
    const cap = shown[m.key] ?? MONTH_CAP;
    return { key: m.key, head: m.head, total: m.total, data: m.rows.slice(0, cap), more: Math.max(0, m.rows.length - cap) };
  });
}

// The card's last 4 px, then "Show more" when the month has more rows than are drawn.
export function MonthFooter({ more, onPress }: { more: number; onPress: () => void }) {
  return (
    <View>
      <View style={{ height: CARD_PAD }} />
      {more > 0 && <Button testID="store-show-more" label={t('show-more')} variant="text" onPress={onPress} style={{ alignSelf: 'center', marginTop: 8 }} />}
    </View>
  );
}

function Footer({ view, namesOpen, onToggleNames }: { view: StoreDetailView; namesOpen: boolean; onToggleNames: () => void }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const names = namesOpen ? view.names : view.names.slice(0, NAMES_SHOWN);
  return (
    <View>
      {view.household?.length ? (
        <View testID="store-section-household">
          <SectionHeader title={t('from-the-household', lang)} />
          <List card>
            {view.household.map((p) => <ListRow key={p.id} two title={p.day} after={p.marker ? <SharedMarker m={p.marker} /> : undefined} right={<LtrText style="amount">{p.amount}</LtrText>} />)}
          </List>
        </View>
      ) : null}
      {view.items.length > 0 && (
        <View testID="store-section-items">
          <SectionHeader title={t('often-bought', lang)} />
          <List card>
            {view.items.map((it) => <ListRow key={it.id} two title={it.name} sub={it.sub} right={<LtrText style="amount">{it.amount}</LtrText>} />)}
          </List>
        </View>
      )}
      <View testID="store-section-names">
        <SectionHeader title={t('names', lang)} link={view.names.length > NAMES_SHOWN ? { label: namesOpen ? t('hide', lang) : view.allNamesLabel, onPress: onToggleNames } : undefined} />
        <List card>
          {names.map((n) => (
            <View key={n.id} testID="store-name-row">
              <ListRow two title={n.name} sub={n.sub} tile={{ icon: n.icon, color: color['ink-2'] }} value={n.how ?? undefined} />
            </View>
          ))}
        </List>
      </View>
      <View testID="store-section-manage">
        <SectionHeader title={t('manage', lang)} />
        <List card>
          <ListRow chevron title={t('change-category', lang)} onPress={() => openSheet('category', { storeKey: view.key, merchant: view.plainName, selectedKey: view.categoryKey })} />
          <ListRow chevron title={t('rename', lang)} onPress={() => openSheet('store-rename', { storeKey: view.key, name: view.plainName })} />
          <ListRow chevron title={t('merge-with', lang)} onPress={() => openSheet('store-merge', { storeKey: view.key, name: view.plainName })} />
          {view.canSplit && <ListRow chevron title={t('split-names', lang)} onPress={() => openSheet('store-split', { storeKey: view.key })} />}
        </List>
      </View>
    </View>
  );
}

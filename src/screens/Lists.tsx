import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { memo, useCallback, useMemo, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { SectionList, View, type SectionListRenderItem } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { ListSlice } from '@/components/List';
import { ListCard, type ListCardView } from '@/components/ListCard';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Press } from '@/components/primitives/Pressable';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { listTitle, periodLabel } from '@/services/shopping/listName';
import { formatCents } from '@/lib/money';
import { useLists, type ListCard as ListData } from '@/hooks/useLists';
import { log } from '@/lib/log';
import { t, tr } from '@/i18n';
import { openListsCount } from '@/i18n/compose';

// prototype/parts/4d-shopping-sharing-screens.html Screen/Lists and Screen/Lists-Empty (spec 2026-09-27 §4). The title and
// the number of open lists, New list, the open lists as ListCards (day, week, month), the renewal note, then the finished
// lists with Use again. Virtualised (SectionList); every text is made once per data change. No list at all: one line
// and the same button.
type Section = { key: 'open' | 'finished'; data: ListData[] };
type FinishedView = { id: number; name: string; meta: string; paid: string | null };
type Made = { (): Promise<number> };
type AnyView = ListCardView | FinishedView;

const LOOK = {
  day: { icon: 'calendar', category: CATEGORY_KEY.coffee },
  week: { icon: 'cart', category: CATEGORY_KEY.delivery },
  month: { icon: 'store', category: 'vers' },
  once: { icon: 'list', category: CATEGORY_KEY.savings },
} as const;

const cardView = (l: ListData, today: string, lang: Lang): ListCardView => ({
  id: l.id, name: listTitle(l, lang), chip: t(l.rhythm, lang), period: periodLabel(l, today, lang), plannedCents: l.plannedCents, planned: t('planned-2', lang),
  fraction: l.total ? l.done / l.total : 0, progress: tr(`${l.done} of ${l.total}`, lang), ticked: t('items-ticked', lang), ...LOOK[l.rhythm],
});
const finishedView = (l: ListData, today: string, lang: Lang): FinishedView => ({
  id: l.id, name: listTitle(l, lang), meta: periodLabel(l, today, lang), paid: l.paidCents != null ? formatCents(l.paidCents, { lang }) : null,
});

const FinishedRow = memo(function FinishedRow({ v, index, count, onOpen, onReuse }: { v: FinishedView; index: number; count: number; onOpen: (id: number) => void; onReuse: (id: number) => void }) {
  const lang = useSession((s) => s.lang);
  const { color, size } = useTheme();
  return (
    <ListSlice index={index} count={count}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
        <Press onPress={() => onOpen(v.id)} style={{ flex: 1, minWidth: 0 }} accessibilityRole="button">
          <Txt weight="500" numberOfLines={1}>{v.name}</Txt>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{v.paid ? `${v.meta} · ${tr('paid', lang)} ${v.paid}` : v.meta}</Txt>
        </Press>
        <Button label={t('use-again', lang)} variant="text" onPress={() => onReuse(v.id)} />
      </View>
    </ListSlice>
  );
});

export function Lists() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const digits = useSession((s) => s.digits);
  const { color, space } = useTheme();
  const showToast = useOverlay((s) => s.showToast);
  const now = useClock();
  const today = amsterdamDay(now);
  const { current, history, hasMore, loadMore, reuse } = useLists();
  const openSheet = useOverlay((s) => s.openSheet);
  const [busy, setBusy] = useState(false);

  const open = useCallback((id: number) => router.push(`/shopping/lists/${id}` as Href), [router]);
  // One tap, one list: a second tap while the first is writing is ignored.
  const go = useCallback(async (make: Made) => {
    if (busy) return;
    setBusy(true);
    try { open(await make()); } catch (e) { log.error('lists.create failed', String(e)); showToast(t('couldn-t-save-try-again', lang)); } finally { setBusy(false); }
  }, [busy, open, showToast, lang]);
  const onNew = useCallback(() => openSheet('new-list'), [openSheet]);
  const onReuse = useCallback((id: number) => { void go(() => reuse(id)); }, [go, reuse]);

  const empty = current != null && history != null && current.length === 0 && history.length === 0;
  const views = useMemo(() => new Map<string, AnyView>([ // eslint-disable-line design
    ...(current ?? []).map((l) => [`open${l.id}`, cardView(l, today, lang)] as const),
    ...(history ?? []).map((l) => [`finished${l.id}`, finishedView(l, today, lang)] as const),
  ]),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [current, history, today, lang, digits]);
  const sections = useMemo<Section[]>(() => (empty ? [] : [
    { key: 'open' as const, data: current ?? [] }, { key: 'finished' as const, data: history ?? [] },
  ].filter((s) => s.data.length > 0)), [empty, current, history]);
  const weekList = useMemo(() => (current ?? []).find((l) => l.rhythm === 'week'), [current]);

  const renderItem = useCallback<SectionListRenderItem<ListData, Section>>(({ item, index, section }) => {
    const v = views.get(`${section.key}${item.id}`);
    if (!v) return null;
    return section.key === 'open'
      ? <ListCard v={v as ListCardView} first={index === 0} onOpen={open} />
      : <FinishedRow v={v as FinishedView} index={index} count={section.data.length} onOpen={open} onReuse={onReuse} />;
  }, [views, open, onReuse]);
  const renderSectionHeader = useCallback(({ section }: { section: Section }) => (
    <SectionHeader title={t(section.key === 'open' ? 'open-2' : 'finished', lang)} />
  ), [lang]);
  const renderSectionFooter = useCallback(({ section }: { section: Section }) => (section.key === 'open' && weekList ? (
    <Banner icon="repeat" title={`⁨${listTitle(weekList, lang)}⁩ ${t('renews-on-monday', lang)}`} sub={t('unticked-items-carry-over-always-items-return-du', lang)} actions={[]} />
  ) : null), [weekList, lang]);

  return (
    <View testID={empty ? 'screen-lists-empty' : 'screen-lists'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('today', lang), onPress: () => goBack(router, '/') }} />
      <SectionList<ListData, Section>
        testID="lists"
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: space['6'] }}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={(
          <>
            <Txt style="title" textStyle={{ marginTop: 4 }}>{t('shopping-list', lang)}</Txt>
            {empty ? (
              <EmptyState icon="list" text={t('no-lists-yet-make-one-for-the-day-the-week-or-th', lang)} screen action={{ label: t('new-list', lang), onPress: onNew }} />
            ) : (
              <>
                {current != null && current.length > 0 && <Txt style="meta" color={color['ink-2']}>{openListsCount(current.length, lang)}</Txt>}
                <View style={{ marginTop: 16 }}><Button label={t('new-list', lang)} variant="primary" icon="plus" onPress={onNew} /></View>
              </>
            )}
          </>
        )}
        sections={sections}
        keyExtractor={keyOf}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        renderSectionFooter={renderSectionFooter}
        initialNumToRender={12}
        windowSize={7}
        onEndReached={hasMore ? loadMore : undefined}
        onEndReachedThreshold={1}
      />
    </View>
  );
}

const keyOf = (l: ListData) => String(l.id);

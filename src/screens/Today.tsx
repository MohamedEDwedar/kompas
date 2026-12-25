import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useState, type ReactNode } from 'react';
import { openBankApp } from '@/integrations/banks/launcher';
import { SetupChecklist, SetupHero } from '@/components/SetupChecklist';
import { ShareOffer } from '@/components/ShareOffer';
import { BalanceLine } from '@/components/BalanceLine';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { log } from '@/lib/log';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useSettingWrite } from '@/hooks/useSettingWrite';
import { TabScreen } from '@/components/TabScreen';
import { Sky } from '@/components/Sky';
import { runAppSync, useSyncState } from '@/services/sync/appSync';
import { Banner } from '@/components/Banner';
import { HeroNumber } from '@/components/HeroNumber';
import { Button } from '@/components/Button';
import { SyncStatus } from '@/components/SyncStatus';
import { FigureTile, FigureMeta, FigureMetaText, FigureLink, MiniTrack } from '@/components/FigureTile';
import { Sparkline } from '@/components/charts/Sparkline';
import { DayBars } from '@/components/DayBars';
import { ComingUp } from '@/components/ComingUp';
import { CategoryTile } from '@/components/CategoryTile';
import { Chip } from '@/components/Chip';
import { SectionHeader } from '@/components/SectionHeader';
import { EmptyState } from '@/components/EmptyState';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { TransactionRow } from '@/components/TransactionRow';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useClock } from '@/lib/clock';
import { useOverlay } from '@/state/overlay';
import { useToday, type BannerModel, type TodayModel } from '@/hooks/useToday';
import { useBalanceLine } from '@/hooks/useBalanceLine';
import { useComingUp } from '@/hooks/useAgenda';
import type { ComingUpRow } from '@/hooks/agendaRows';
import { useReconnect } from '@/hooks/useReconnect';
import { paymentRoute } from '@/navigation/paymentRoute';
import { t } from '@/i18n';
import { relativeDay, formatDay, amsterdamDay } from '@/lib/dates';
import { daysBetween } from '@/lib/dateMath';
import { formatCents } from '@/lib/money';
import {
  accountsCount,
  belowZero,
  commitmentDue,
  daysAgo,
  daysLeftLower,
  dotLine,
  dayOfCycle,
  paidOf,
  perDayAverage,
  perDayUntilPayday,
  shortfall,
  todayLower,
} from '@/i18n/compose';

// prototype skyFit(): the sky ends 44 px under the hero, or 12 px when a section header follows it (first
// run, payday). Until the hero has been laid out, the stylesheet's `--sky-h` values stand in.
const SKY_PAD = { default: 44, beforeHeader: 12 } as const;
const SKY_FALLBACK = 214;

/** A demo state as its frame writes it: `sharedOwe` is `today-shared-owe`. */
const kebab = (state: string) => state.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const whole = (cents: number, lang: Lang) => formatCents(cents, { lang, whole: true });
function pairs<T>(xs: T[]): T[][] {
  const rows: T[][] = [];
  xs.forEach((x, i) => (i % 2 ? rows[rows.length - 1].push(x) : rows.push([x])));
  return rows;
}

export function Today() {
  const router = useRouter();
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const now = useClock();
  const { data: model } = useToday();
  const openSheet = useOverlay((s) => s.openSheet);
  const showToast = useOverlay((s) => s.showToast);
  const demo = useSession((s) => s.demo);
  // Phase 5: a running sync shows in the last line; pulling down runs one by hand (forced past the 3 h gap).
  const syncing = useSyncState((s) => s.running) && !demo;
  async function pull() {
    const s = await runAppSync('manual');
    if (s.steps.find((x) => x.name === 'bank')?.status === 'cap') showToast(t('bank-limit-reached-again-tomorrow', lang));
  }
  const writeSetting = useSettingWrite();
  const reconnect = useReconnect();
  const comingUp = useComingUp();
  const { noHousehold, line, others } = useBalanceLine();
  const [heroBottom, setHeroBottom] = useState<number | null>(null);

  if (!model) return null;

  const isSetup = model.setup;
  const isNoPayday = model.paydayBanner;
  const isPayday = model.showReview;
  const isNegative = model.hero?.negative ?? false;
  const isData = !isSetup && !isNoPayday && !isPayday && !isNegative;
  const cycle = isSetup || isNoPayday ? null : model.cycle;
  // Who owes whom, on every Today with a figure. The demo's frames of a household are its `shared` states; the others are Today without one.
  const balanceLine = !isSetup && !isNoPayday && (!demo || state?.startsWith('shared')) ? line : null;

  // Coming up: a payment opens its own page, an appointment or a to-do its sheet.
  function openNext(r: ComingUpRow) {
    const to = r.target && paymentRoute(r.target);
    if (to) router.push(to);
    else if (r.taskId != null) openSheet('agenda-detail', { id: r.taskId });
  }

  function bannerActions(b: BannerModel) {
    const actions: { label: string; onPress: () => void; muted?: boolean }[] = [];
    if (b.action) {
      actions.push({
        label: b.action,
        onPress: () => {
          if (b.renew) reconnect(b.renew);
          else if (b.openBankApp && !demo) void openBankApp().catch((e) => log.warn('bank app open failed', String(e)));
          else if (b.route) router.push(b.route as Href);
          else if (b.sheet) openSheet(b.sheet, b.sheetProps);
          else showToast(b.action!);
        },
      });
    }
    if (b.mutedAction) {
      // Outside demo a banner with a dismissKey remembers the choice ("Later" on the bank banner) and goes away.
      const dismiss = b.dismissKey && !demo ? b.dismissKey : null;
      actions.push({
        label: b.mutedAction,
        muted: true,
        onPress: dismiss
          ? () => { void writeSetting(dismiss, b.dismissValue ?? true, { kind: 'bannerDismiss' }); }
          : () => showToast(b.mutedAction!),
      });
    }
    return actions;
  }

  const heroMeta = isSetup
    ? t('import-your-transactions-first', lang)
    : isNoPayday
      ? undefined
      : isNegative && model.hero
        ? belowZero(Math.abs(model.hero.safeCents), lang)
        : model.hero
          ? perDayUntilPayday(whole(model.hero.perDayEuros * 100, lang), model.cycle?.left ?? 0, lang)
          : undefined;

  const ring = cycle
    ? { fraction: cycle.elapsed / cycle.days, days: cycle.left, daysLabel: t('days', lang), caption: dayOfCycle(cycle.elapsed, cycle.days, lang) }
    : undefined;

  const next = model.fixed.next;
  const nextLine = next && (
    <FigureMeta>
      <FigureMetaText>{commitmentDue(next.label, formatDay(next.date, 'en'), lang)}</FigureMetaText>
      <Chip variant="status" status={next.status} sm label={next.status === 'fine' ? t('on-track', lang) : shortfall(next.shortCents ?? 0, lang)} />
    </FigureMeta>
  );
  const checklist = isSetup ? model.setupChecklist : null;
  // Under the hero: the checklist, the afford button or a figure row (all cards on the sky edge), or only the Budgets header (payday).
  const cardUnderHero = !!checklist || isData || !!balanceLine || ((isNegative || isNoPayday) && !!model.balance);
  const skyHeight = heroBottom === null ? SKY_FALLBACK : heroBottom + (cardUnderHero ? SKY_PAD.default : SKY_PAD.beforeHeader);

  return (
    <TabScreen
      testID={state ? `screen-today-${kebab(state)}` : 'screen-today'}
      title={t('today', lang)}
      onRefresh={demo ? undefined : () => { void pull(); }}
      refreshing={syncing}
      sky={isNegative ? 'negative' : 'on'}
    >
      <Sky height={skyHeight} negative={isNegative} />
      {model.banners.map((b, i) => (
        <Banner key={i} onSky title={b.title} sub={b.sub} tone={b.tone === 'info' ? 'brand' : b.tone} actions={bannerActions(b)} />
      ))}

      {/* prototype/parts/1-head.html `.banner + .hero.flat{margin-top:16px}`: a gap under the banners. */}
      <View testID="hero-slot" style={model.banners.length ? { marginTop: 16 } : undefined} onLayout={(e) => setHeroBottom(Math.round(e.nativeEvent.layout.y + e.nativeEvent.layout.height))}>
        {checklist ? <SetupHero model={checklist} /> : <HeroNumber
          flat
          safeCents={model.hero && !isSetup && !isNoPayday ? model.hero.safeCents : null}
          negative={isNegative}
          meta={heroMeta}
          metaLink={isNoPayday ? { label: t('set-your-payday', lang), onPress: () => openSheet('income') } : undefined}
          ring={ring}
          onPress={isSetup || isNoPayday ? undefined : () => openSheet('explain', { kind: 'left' })}
        />}
      </View>

      {/* kompas-ui-spec.md §5.1 (27 Sep 2026): the first run is a checklist, not banners over an empty hero. */}
      {checklist && (
        <>
          <SetupChecklist model={checklist} onStep={(st) => (st.route ? router.push(st.route as Href) : st.sheet ? openSheet(st.sheet) : undefined)} />
          {noHousehold && <ShareOffer />}
          <Txt color={color['ink-2']} textStyle={{ fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 20, marginHorizontal: 8 }}>{t('after-you-add-a-source-left-to-spend-and-your-bu', lang)}</Txt>
        </>
      )}

      {isData && (
        <View style={{ marginTop: 12 }}>
          <Button label={t('can-i-afford-it', lang)} variant="secondary" icon="scale" onPress={() => openSheet('check')} />
        </View>
      )}

      {/* The household's lines: who owes whom, and under it the place for what the joint account says (the C8 joint account design). */}
      {balanceLine && <BalanceLine line={balanceLine} others={others} onPress={() => router.push('/plan/shared')} />}

      {isData && model.balance && <DataFigures model={model} nextLine={nextLine} now={now} />}

      {isNegative && model.balance && (
        <FigureRow>
          <FigureTile kicker={t('balance', lang)} cents={model.balance.cents}>
            <FigureMeta>{daysAgo(daysBetween(model.balance.asOf, amsterdamDay(now)), lang)}</FigureMeta>
          </FigureTile>
          <FigureTile kicker={`${t('fixed-costs', lang)} ${t('still-to-pay', lang)}`} cents={model.fixed.remainingCents} onPress={() => router.push('/plan/fixed')}>
            {nextLine}
          </FigureTile>
        </FigureRow>
      )}

      {isNoPayday && model.balance && (
        <FigureRow>
          <FigureTile kicker={t('balance', lang)} cents={model.balance.cents}>
            <FigureMeta>{relativeDay(model.balance.asOf, now, lang)}</FigureMeta>
          </FigureTile>
          <FigureTile kicker={`${t('fixed-costs', lang)} ${t('found', lang)}`} cents={model.fixed.foundCents} />
        </FigureRow>
      )}

      {isData && model.daily && cycle && (
        <DayBars
          valuesCents={model.daily.valuesCents}
          days={cycle.days}
          allowanceCents={model.daily.allowanceCents}
          totalCents={model.daily.totalCents}
          averageLabel={perDayAverage(whole(model.daily.averageCents, lang), lang)}
          startLabel={formatDay(cycle.start, lang)}
          todayLabel={todayLower(lang)}
          endLabel={formatDay(cycle.end, lang)}
        />
      )}

      {!isSetup && !isNoPayday && <ComingUp rows={comingUp} onOpen={openNext} onAll={() => router.navigate('/agenda')} />}

      {!isNoPayday && !checklist && (
        <>
          <SectionHeader
            title={t('budgets', lang)}
            note={isData && cycle ? daysLeftLower(cycle.left, lang) : undefined}
            link={isSetup ? undefined : { label: t('all', lang), onPress: () => router.push('/plan/budgets') }}
          />
          {isSetup ? (
            <EmptyState icon="plan" text={t('after-importing-i-will-suggest-budgets', lang)} />
          ) : (
            // `.cat-grid`: two equal columns, 10 px apart; an odd last tile keeps its half (a spacer fills the rest).
            <View style={{ gap: 10 }}>
              {pairs(model.rulers).map((pair) => (
                <View key={pair[0].categoryKey} testID="category-row" style={{ flexDirection: 'row', gap: 10 }}>
                  {pair.map((r) => (
                    <View key={r.categoryKey} style={{ flex: 1 }}>
                      <CategoryTile
                        categoryKey={r.categoryKey}
                        label={r.label}
                        spentCents={r.spentCents}
                        limitCents={r.limitCents}
                        status={r.status}
                        elapsed={cycle ? cycle.elapsed / cycle.days : 0}
                        onPress={() => router.push(`/money/category/${r.categoryKey}`)}
                      />
                    </View>
                  ))}
                  {pair.length === 1 && <View style={{ flex: 1 }} />}
                </View>
              ))}
            </View>
          )}
        </>
      )}

      {(isData || isNoPayday) && (
        <>
          <SectionHeader title={t('latest-transactions', lang)} link={{ label: t('all', lang), onPress: () => router.push('/money/transactions') }} />
          <List card>
            {model.latest.map((tx) => (
              <TransactionRow key={tx.id} tx={tx} onPress={() => router.push(`/money/transactions/${tx.id}`)} />
            ))}
          </List>
        </>
      )}

      {/* The quiet last line (the C2 frames): the live sync only on Today, the stored text otherwise. */}
      <View testID="sync-line" style={{ marginTop: 16 }}>
        <SyncStatus state={syncing ? 'syncing' : model.sync.state} text={syncing ? t('updating', lang) : model.sync.text} />
      </View>
    </TabScreen>
  );
}

// `.figs`: a two-column grid of FigureTiles, 10 px apart, 14 px under the hero or quick actions.
function FigureRow({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>{children}</View>;
}

// The data state's three tiles: Saldo across the grid (balance sparkline + accounts link), Vaste lasten
// (paid track, next commitment), Openstaand (Klarna purchases as track segments).
function DataFigures({ model, nextLine, now }: { model: TodayModel; nextLine: ReactNode; now: Date }) {
  const router = useRouter();
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const openSheet = useOverlay((s) => s.openSheet);
  const demo = useSession((s) => s.demo);
  const balance = model.balance!;
  const paidCents = model.fixed.foundCents - model.fixed.remainingCents;
  const partsTotal = model.liabilityParts.reduce((a, p) => a + p.cents, 0);
  const klarna = dotLine([t('klarna', lang), ...model.liabilityParts.map((p) => `${p.name}\u00a0${whole(p.cents, lang).replace(/ /g, '\u00a0')}`)], lang); // a line breaks between two shops, never before an amount
  return (
    <>
      <View style={{ marginTop: 14 }}>
        <FigureTile
          wide
          kicker={t('balance', lang)}
          cents={balance.cents}
          onPress={() => openSheet('accounts')}
          side={
            <View style={{ alignItems: 'flex-end', gap: 2 }}>
              <Sparkline points={model.balanceSeries} width={96} height={30} color={color.brand} />
              <FigureLink label={accountsCount(balance.accounts, undefined, lang)} />
            </View>
          }
        >
          <FigureMeta>{relativeDay(balance.asOf, now, lang)}</FigureMeta>
        </FigureTile>
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        <FigureTile kicker={`${t('fixed-costs', lang)} ${t('still-to-pay', lang)}`} cents={model.fixed.remainingCents} onPress={() => router.push('/plan/fixed')}>
          <MiniTrack color={categoryColor(CATEGORY_KEY.housing)} segments={[{ fraction: model.fixed.foundCents > 0 ? paidCents / model.fixed.foundCents : 0 }]} />
          <FigureMeta>{paidOf(whole(paidCents, lang), whole(model.fixed.foundCents, lang), lang).map((part) => <FigureMetaText key={part}>{part}</FigureMetaText>)}</FigureMeta>
          {nextLine}
        </FigureTile>
        <FigureTile
          kicker={t('outstanding', lang)}
          cents={model.liabilitiesCents}
          // Decision 7.1: a provider with no known balance asks nothing; the tile says so and Edit opens the sheet (the unknown one counts 0).
          value={model.liabilitiesUnknown && (demo || model.unknownLiability) ? (
            <Press onPress={() => openSheet('liability', demo ? undefined : { ...model.unknownLiability! })}>
              <Txt weight="500" color={color.brand}>{t('balance-unknown-edit', lang)}</Txt>
            </Press>
          ) : undefined}
          onPress={model.liabilitiesUnknown ? undefined : () => router.push('/plan/outstanding')}
        >
          {!model.liabilitiesUnknown && (
            <MiniTrack
              color={categoryColor(CATEGORY_KEY.outstanding)}
              segments={model.liabilityParts.map((p, i) => ({ fraction: partsTotal > 0 ? p.cents / partsTotal : 0, dim: i > 0 }))}
            />
          )}
          {!model.liabilitiesUnknown && model.liabilityParts.length > 0 && <FigureMeta>{klarna}</FigureMeta>}
        </FigureTile>
      </View>
    </>
  );
}

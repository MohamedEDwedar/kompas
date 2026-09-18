import type { ReactNode } from 'react';
import { useRouter, type Href } from 'expo-router';
import { ScrollView, View, Text } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { BrandBar } from '@/components/BrandBar';
import { SyncStatus } from '@/components/SyncStatus';
import { Banner } from '@/components/Banner';
import { HeroNumber } from '@/components/HeroNumber';
import { QuickAction } from '@/components/QuickAction';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { PaceRuler } from '@/components/PaceRuler';
import { EmptyState } from '@/components/EmptyState';
import { ReviewCard } from '@/components/ReviewCard';
import { List } from '@/components/List';
import { TransactionRow } from '@/components/TransactionRow';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { useTheme, fontFamily, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useClock } from '@/lib/clock';
import { useOverlay } from '@/state/overlay';
import { useToday, type BannerModel } from '@/hooks/useToday';
import { t } from '@/i18n';
import { relativeDay, formatDay, formatTime } from '@/lib/dates';
import { daysBetween, toIso } from '@/lib/dateMath';
import { formatCents } from '@/lib/money';
import {
  accountsCount,
  belowZero,
  commitmentDue,
  daysAgo,
  dayOfCycle,
  fixedCostsCount,
  inboxUnread,
  paydayOn,
  perDayUntilPayday,
  receiptCount,
  shortfall,
} from '@/i18n/compose';

// The figures card's key text: a bold word (16px, weight 400, ink) followed by an optional plain
// suffix (14px, ink-2) — prototype/parts/1-head.html's ".kv .k" / ".kv .k b" rule, which isn't any
// existing Txt style, so it's built locally rather than adding a one-off preset just for this screen.
function FigureKey({ bold, rest }: { bold: string; rest?: string }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  return (
    // prototype's `.kv .k` / `.kv .k b` set only font-size; line-height inherits .phone's body 24px.
    <Text style={{ fontFamily: fontFamily(lang, '400') }}>
      <Text style={{ fontSize: 16, lineHeight: 24, color: color.ink }}>{bold}</Text>
      {rest ? <Text style={{ fontSize: 14, lineHeight: 24, color: color['ink-2'] }}>{` ${rest}`}</Text> : null}
    </Text>
  );
}

function FigureRow({ children, value, right, onPress }: { children: ReactNode; value?: number; right?: ReactNode; onPress?: () => void }) {
  const { color } = useTheme();
  const body = (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 40 }}>
      {children}
      {right ?? (value !== undefined && <MoneyText cents={value} size="m" color={color.ink} />)}
    </View>
  );
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}

// The phone-frame chrome every prototype reference screenshot carries above the screen itself
// (prototype's `.statusbar`, 32px, outside any `.screen` section): real time / today's date, never
// mirrored in RTL. Local to this screen for now — the next screen to need it should promote this
// (and BrandBar's placement) into the shared tab layout instead of copying it.
function PhoneStatus() {
  const { color, space } = useTheme();
  const lang = useSession((s) => s.lang);
  const now = useClock();
  return (
    <View style={{ height: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.screen }}>
      <Txt style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 24, direction: 'ltr' }}>{formatTime(now.toISOString())}</Txt>
      <Txt style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 24, direction: 'ltr' }}>{formatDay(toIso(now), lang)}</Txt>
    </View>
  );
}

function Figures({ children }: { children: ReactNode }) {
  const { color } = useTheme();
  const rows = (Array.isArray(children) ? children : [children]).filter(Boolean);
  return (
    <Card padded={false} style={{ marginTop: 16, paddingHorizontal: 16, paddingVertical: 10, gap: 2 }}>
      {rows.map((row, i) => (
        <View key={i} style={i > 0 ? { borderTopWidth: 1, borderTopColor: color.rule } : undefined}>{row}</View>
      ))}
    </Card>
  );
}

export function Today() {
  const router = useRouter();
  const { color, space } = useTheme();
  const lang = useSession((s) => s.lang);
  const now = useClock();
  const { data: model } = useToday();
  const { openSheet, showToast } = useOverlay();

  if (!model) return null;

  const isSetup = model.setup;
  const isNoPayday = model.paydayBanner;
  const isPayday = model.showReview;
  const isNegative = model.hero?.negative ?? false;
  const isData = !isSetup && !isNoPayday && !isPayday && !isNegative;

  function bannerActions(b: BannerModel) {
    const actions: { label: string; onPress: () => void; muted?: boolean }[] = [];
    if (b.action) {
      actions.push({
        label: b.action,
        onPress: () => {
          if (b.route) router.push(b.route as Href);
          else if (b.sheet) openSheet(b.sheet);
          else showToast(b.action!);
        },
      });
    }
    if (b.mutedAction) actions.push({ label: b.mutedAction, muted: true, onPress: () => showToast(b.mutedAction!) });
    return actions;
  }

  const headerIcons = [
    { name: 'bell' as const, onPress: () => router.push('/inbox'), count: model.inboxUnread, label: model.inboxUnread > 0 ? inboxUnread(model.inboxUnread, lang) : t('inbox', lang) },
    { name: 'chat' as const, onPress: () => router.push('/chat'), label: t('chat', lang) },
    { name: 'settings' as const, onPress: () => router.push('/settings'), label: t('instellingen', lang) },
  ];

  const heroMeta = isSetup
    ? t('importeer-eerst-je-transacties', lang)
    : isNoPayday
      ? undefined
      : isNegative && model.hero
        ? belowZero(Math.abs(model.hero.safeCents), lang)
        : model.hero
          ? perDayUntilPayday(formatCents(model.hero.perDayEuros * 100, { whole: true }), model.cycle?.left ?? 0, lang)
          : undefined;

  const progress = model.cycle && !isSetup && !isNoPayday
    ? {
        fraction: model.cycle.elapsed / model.cycle.days,
        tick: model.cycle.elapsed / model.cycle.days,
        start: formatDay(model.cycle.start, lang),
        middle: dayOfCycle(model.cycle.elapsed, model.cycle.days, lang),
        end: paydayOn(formatDay(model.cycle.nextPayday, 'nl'), lang),
      }
    : undefined;

  const showBudgets = !isNoPayday;
  const showLatest = isData || isNoPayday;
  const next = model.fixed.next;

  return (
    <View style={{ flex: 1, backgroundColor: color.paper }}>
      <PhoneStatus />
      <BrandBar icons={headerIcons} />
      <ScreenHeader title={t('vandaag', lang)} sync={<SyncStatus state={model.sync.state} text={model.sync.text} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {model.banners.map((b, i) => (
          <Banner key={i} title={b.title} sub={b.sub} tone={b.tone === 'info' ? 'brand' : b.tone} actions={bannerActions(b)} />
        ))}

        <HeroNumber
          safeCents={model.hero?.safeCents ?? null}
          negative={isNegative}
          meta={heroMeta}
          metaLink={isNoPayday ? { label: t('stel-je-salarisdag-in', lang), onPress: () => openSheet('income') } : undefined}
          progress={progress}
          onPress={isSetup || isNoPayday ? undefined : () => openSheet('explain')}
        />

        {isData && (
          <QuickAction
            items={[
              { icon: 'scale', label: t('check', lang), color: color.brand, onPress: () => openSheet('check') },
              { icon: 'bookmark', label: t('wens', lang), color: categoryColor('kleding'), onPress: () => openSheet('wish') },
              { icon: 'cash', label: t('contant', lang), color: categoryColor('inkomen'), onPress: () => openSheet('cash') },
            ]}
          />
        )}

        {isData && model.balance && (
          <Figures>
            <FigureRow onPress={() => openSheet('accounts')} value={model.balance.cents}>
              <FigureKey bold={t('saldo', lang)} rest={accountsCount(model.balance.accounts, relativeDay(model.balance.asOf, now, 'nl'), lang)} />
            </FigureRow>
            <FigureRow value={model.fixed.remainingCents}>
              <FigureKey bold={t('vaste-lasten', lang)} rest={t('nog-te-betalen', lang)} />
            </FigureRow>
            {next && (
              <FigureRow
                onPress={() => router.push('/plan/fixed')}
                right={<Chip variant="status" status={next.status} sm label={next.status === 'fine' ? t('op-schema', lang) : shortfall(next.shortCents ?? 0, lang)} />}
              >
                <Txt style="meta" color={color['ink-2']} textStyle={{ lineHeight: 24 }}>{commitmentDue(next.label, formatDay(next.date, 'nl'), lang)}</Txt>
              </FigureRow>
            )}
            <FigureRow value={model.liabilitiesCents}>
              <FigureKey bold={t('openstaand', lang)} rest="Klarna" />
            </FigureRow>
          </Figures>
        )}

        {isNegative && model.balance && (
          <Figures>
            <FigureRow value={model.balance.cents}>
              <FigureKey bold={t('saldo', lang)} rest={daysAgo(daysBetween(model.balance.asOf, toIso(now)), lang)} />
            </FigureRow>
            <FigureRow value={model.fixed.remainingCents}>
              <FigureKey bold={t('vaste-lasten', lang)} rest={t('nog-te-betalen', lang)} />
            </FigureRow>
            {next && (
              <FigureRow
                onPress={() => router.push('/plan/fixed')}
                right={<Chip variant="status" status={next.status} sm label={next.status === 'fine' ? t('op-schema', lang) : shortfall(next.shortCents ?? 0, lang)} />}
              >
                <Txt style="meta" color={color['ink-2']} textStyle={{ lineHeight: 24 }}>{commitmentDue(next.label, formatDay(next.date, 'nl'), lang)}</Txt>
              </FigureRow>
            )}
          </Figures>
        )}

        {isNoPayday && model.balance && (
          <Figures>
            <FigureRow value={model.balance.cents}>
              <FigureKey bold={t('saldo', lang)} rest={relativeDay(model.balance.asOf, now, lang)} />
            </FigureRow>
            <FigureRow value={model.fixed.foundCents}>
              <FigureKey bold={t('vaste-lasten', lang)} rest={t('gevonden', lang)} />
            </FigureRow>
          </Figures>
        )}

        {isPayday && (
          <>
            <SectionHeader title={t('weekoverzicht', lang)} />
            <ReviewCard title={t('weekoverzicht-klaar', lang)} sub={t('2-minuten-4-transacties-om-in-te-delen', lang)} onPress={() => router.push('/review')} />
          </>
        )}

        {showBudgets && (
          <>
            <SectionHeader title={t('budgetten', lang)} link={isSetup ? undefined : { label: t('alles', lang), onPress: () => router.push('/plan/budgets') }} />
            {isSetup ? (
              <EmptyState icon="plan" text={t('na-het-importeren-stel-ik-budgetten-voor', lang)} />
            ) : (
              model.rulers.map((r) => (
                <PaceRuler
                  key={r.categoryKey}
                  categoryKey={r.categoryKey}
                  label={r.label}
                  spentCents={r.spentCents}
                  limitCents={r.limitCents}
                  status={r.status}
                  elapsed={model.cycle ? model.cycle.elapsed / model.cycle.days : 0}
                  onPress={() => router.push(`/insights/category/${r.categoryKey}`)}
                />
              ))
            )}
          </>
        )}

        {isData && (
          <>
            <SectionHeader title={t('te-bevestigen', lang)} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Chip variant="count" icon="bank" label={fixedCostsCount(model.toConfirm.fixed, lang)} onPress={() => router.push('/plan/confirm')} />
              <Chip variant="count" icon="receipt" label={receiptCount(model.toConfirm.receipts, lang)} onPress={() => router.push('/scan/review/demo-lidl-34-18')} />
            </View>
          </>
        )}

        {showLatest && (
          <>
            <SectionHeader title={t('laatste-transacties', lang)} link={{ label: t('alles', lang), onPress: () => router.push('/transactions') }} />
            <List card>
              {model.latest.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} onPress={() => router.push(`/transactions/${tx.id}`)} />
              ))}
            </List>
          </>
        )}
      </ScrollView>
    </View>
  );
}

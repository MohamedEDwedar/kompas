import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Card } from '@/components/Card';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import { KvRow } from '@/components/KvRow';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { MoneyText } from '@/components/MoneyText';
import { Press } from '@/components/primitives/Pressable';
import { RowChevron } from '@/components/Icon';
import { SectionHeader } from '@/components/SectionHeader';
import { SettleProposal } from '@/components/SettleProposal';
import { PaymentInPlan } from '@/components/PaymentInPlan';
import { SharedMarker } from '@/components/SharedMarker';
import { SyncLine } from '@/components/SyncLine';
import { Tile } from '@/components/Tile';
import { ProgressBar } from '@/components/charts/ProgressBar';
import type { IconName } from '@/components/icons.gen';
import { categoryColor, useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { formatDay, formatTime } from '@/lib/dates';
import { isListed, nothingShared } from '@/hooks/useBalanceLine';
import { useSharingSplit } from '@/hooks/useSharingSplit';
import { useSharing } from '@/hooks/useSharing';
import type { BalanceEntry, BalanceView } from '@/sharing/settle';
import { useSyncLine, type SyncLineView } from '@/hooks/useSyncLine';
import { countedLate, cycleRange, notFromMember, owesYou, paidBy, sinceShared, transferFrom, transferTo, youOwe } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { t, trStored } from '@/i18n';

// prototype/parts/areas/plan-screens.html Screen/SharingSplit and its states (kompas-ui-spec.md §5.56; `?state=` in the demo).
// Who owes whom, whether the other phone has it, the questions about money that came in, your share of the period, the shared fixed costs, what the others paid and the settle-ups.
// Everything is computed on read (src/sharing/settle.ts). With three or more members the rows are netted pairs and the card never claims one bilateral debt.
const ICONS: Record<string, IconName> = { wonen: 'bank', verzekeringen: 'zap', abonnementen: 'globe' };

export function SharingSplit() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const split = useSharingSplit();
  const { view, loading } = split;
  const sync = useSyncLine();
  const { model } = useSharing();
  const openSheet = useOverlay((s) => s.openSheet);
  if (loading) return null;
  const none = demo ? state === 'nohousehold' : !view;
  const empty = !view || nothingShared(view);
  const listAll = !!view && isListed(view);
  // Marking a cost shared needs someone to share it with.
  const canShare = !!view && view.members.filter((m) => !m.removedAt).length > 1;
  const [asked] = view?.proposals ?? [];
  const kind = none ? '-nohousehold' : empty ? '-empty' : listAll ? '-group' : asked ? (asked.amountCents === view!.rows.find((r) => r.memberId === asked.memberId)?.cents ? '-proposal' : '-proposal-other')
    : split.planned.length ? '-inplan' : view!.balanceCents === 0 ? '-even' : view!.balanceCents < 0 ? '-owe' : demo && state === 'waiting' ? '-waiting' : '';
  return (
    <View testID={`screen-sharing-split${kind}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => goBack(router, '/plan') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('shared', lang)}</Txt>
        {none ? (
          <EmptyState icon="users" text={t('do-you-share-costs-with-a-partner', lang)} paddingTop={96} action={{ label: t('set-up', lang), onPress: () => openSheet('share-pair') }} note={t('no-account-and-no-server-what-you-share-goes-fro', lang)} />
        ) : empty ? (
          <EmptyState icon="scale" text={t('no-shared-costs-yet', lang)} paddingTop={96} action={canShare ? { label: t('mark-a-fixed-cost-as-shared', lang), onPress: () => router.push('/plan/fixed') } : undefined} />
        ) : (
          <Body split={split} view={view!} household={model?.household?.name ?? 'Thuis'} sync={sync} />
        )}
      </ScrollView>
    </View>
  );
}

function Body({ split, view, household, sync }: { split: ReturnType<typeof useSharingSplit>; view: BalanceView; household: string; sync: SyncLineView | null }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const names = new Map(view.members.map((m) => [m.id, m]));
  const myIncome = names.get(view.me)?.splitIncomeCents ?? null;
  // One card for each payment that is asked about; two members it can be from are both named on it.
  const asked = view.proposals.filter((p, n, all) => all.findIndex((x) => x.transactionId === p.transactionId) === n);
  const open = new Set(view.proposals.flatMap((p) => (p.or ? [p.memberId, p.or] : [p.memberId])));
  // While a question about their money is open nothing is settled up by hand: one payment is never recorded twice.
  const settleFor = (r: BalanceView['rows'][number]) => (r.cents === 0 || open.has(r.memberId) ? undefined
    : () => openSheet(r.cents > 0 ? 'share-settle' : 'share-settle-owe', demo ? undefined : { memberId: r.memberId, name: r.name, cents: Math.abs(r.cents) }));
  // One balance card: the first row with something owed either way; with more than one pair (netted, or a member who left still owing) every row is listed under it.
  const listAll = isListed(view), even = view.rows.every((r) => r.cents === 0);
  const lead = listAll || even ? null : view.rows.find((r) => r.cents !== 0)!;
  const settleLead = lead && settleFor(lead);
  const theirs = [...view.entries.filter((e) => e.payerId !== view.me), ...view.late].sort((a, b) => b.day.localeCompare(a.day));
  const byPayer = [...new Set(theirs.map((e) => e.payerId))].map((payer) => [payer, theirs.filter((e) => e.payerId === payer)] as const);
  const questions = asked.length + split.planned.length;
  const top = (n: number) => (n === 0 && sync ? 4 : 12);
  return (
    <>
      <Txt style="meta" color={color['ink-2']}>
        {trStored(household, lang)} · {view.period ? cycleRange(formatDay(view.period.start, 'en'), formatDay(view.period.end, 'en'), lang) : ''}
      </Txt>

      {/* The joint account's line stands here, above the balance (the C8 joint account design). */}
      <Card padded={false} style={{ marginTop: 16, padding: 16 }} testID="balance-card">
        {even ? <Txt style="title">{t('you-re-even', lang)}</Txt> : (
          <>
            <Txt style="kicker" color={color['ink-2']}>{lead ? (lead.cents > 0 ? owesYou : youOwe)(trStored(lead.name, lang), lang) : t('net-balance', lang)}</Txt>
            <MoneyText cents={lead ? Math.abs(lead.cents) : view.balanceCents} size="xl" />
            {view.sinceDay && <Txt style="meta" color={color['ink-2']}>{sinceShared(formatDay(view.sinceDay, 'en'), view.purchaseCount, lang)}</Txt>}
            {settleLead && <Button label={t('settle-up', lang)} variant="primary" style={{ marginTop: 12 }} onPress={settleLead} />}
          </>
        )}
      </Card>
      {listAll && !even && (
        <View style={{ marginTop: 12 }}><List card>
          {view.rows.filter((r) => r.cents !== 0).map((r) => (
            <ListRow key={r.memberId} wrap title={trStored(r.name, lang)} right={<><MoneyText cents={r.cents} size="m" sign="plus" />{settleFor(r) && <RowChevron />}</>} onPress={settleFor(r)} />
          ))}
        </List></View>
      )}
      <SyncLine line={sync} />
      {asked.map((p, n) => <SettleProposal key={p.transactionId} p={p} view={view} marginTop={top(n)} onYes={(memberId) => split.itIs(p, memberId)} onNo={() => split.itIsNot(p)} />)}
      {split.planned.map((p, n) => <PaymentInPlan key={`${p.kind}${p.id}`} p={p} marginTop={top(asked.length + n)} onSettles={() => split.outOfPlan(p)} onKeep={() => split.keep(p)} />)}

      <Card padded={false} style={{ marginTop: top(questions), paddingVertical: 12, paddingHorizontal: 16 }}>
        <KvRow k={t('shared-costs-this-period', lang)} v={<MoneyText cents={view.periodTotalCents} size="m" />} />
        <KvRow k={null} bold={t('your-share', lang)} v={<MoneyText cents={view.yourShareCents} size="l" />} />
        <ProgressBar fraction={view.periodTotalCents ? view.yourShareCents / view.periodTotalCents : 0} color={color.brand} />
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 6 }}>{t('left-to-spend-on-today-uses-your-share', lang)}</Txt>
      </Card>

      <View style={{ marginTop: 12 }}><List card>
        <ListRow
          title={t('your-income-for-splitting', lang)}
          wrap
          tile={{ icon: 'coins', color: color.brand }}
          right={<>{myIncome != null ? <MoneyText cents={myIncome} size="m" /> : <Txt style="meta" color={color['ink-2']}>{t('not-set', lang)}</Txt>}<RowChevron /></>}
          onPress={() => openSheet('share-income')}
        />
      </List></View>

      {view.fixed.length > 0 && (
        <>
          <SectionHeader title={t('shared-fixed-costs', lang)} />
          <List card>
            {view.fixed.map((f) => (
              <Press key={f.shareId} accessibilityLabel={`${trStored(f.label, lang)}, ${f.ratio}, ${t('your-share-2', lang)} ${formatCents(f.yourShareCents, { lang })}`} onPress={() => (demo ? openSheet('share-split') : router.push(`/plan/fixed/${f.commitmentId}`))}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 }}>
                  <Tile icon={ICONS[f.categoryKey] ?? 'scale'} color={categoryColor(f.categoryKey)} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Txt weight="500" textStyle={{ flexShrink: 1 }}>{trStored(f.label, lang)}</Txt>
                      <View style={{ direction: 'ltr' }}><Chip label={f.ratio} sm /></View>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
                      <Txt style="meta" color={color['ink-2']}>{t('your-share-2', lang)}</Txt>
                      <MoneyText cents={f.yourShareCents} size="meta" color={color['ink-2']} />
                    </View>
                  </View>
                  <MoneyText cents={f.fullCents} size="m" />
                  <RowChevron />
                </View>
              </Press>
            ))}
          </List>
        </>
      )}

      {byPayer.map(([payer, list]) => (
        <View key={payer}>
          <SectionHeader title={paidBy(names.get(payer)?.name ?? '', lang)} />
          <List card>{list.map((e) => <PaidRow key={`${e.shareId}|${e.day}`} e={e} me={view.me} payer={names.get(payer)} />)}</List>
        </View>
      ))}

      {view.settled.length > 0 && (
        <>
          <SectionHeader title={t('settled', lang)} />
          <List card>
            {view.settled.map((s, i) => {
              const sub = s.transactionId != null ? `${formatDay(s.day, lang)} · ${t('matched-with-your-bank', lang)}` : formatDay(s.day, lang);
              return (
                <ListRow
                  key={s.shareId ?? i} two tile={{ icon: 'check', color: color.brand }}
                  title={s.outgoing ? transferTo(s.name, lang) : transferFrom(s.name, lang)}
                  // Only the one who received the money takes it back.
                  {...(s.outgoing ? { sub } : {
                    subNode: (
                      <>
                        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{sub}</Txt>
                        <Press onPress={() => split.takeBack(s)} hitSlop={12} style={{ alignSelf: 'flex-start', marginTop: 2 }}>
                          <Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{notFromMember(s.name, lang)}</Txt>
                        </Press>
                      </>
                    ),
                  })}
                  right={<MoneyText cents={s.amountCents} size="m" />}
                />
              );
            })}
          </List>
        </>
      )}
    </>
  );
}

/** What another member paid, under its own day. When this phone heard of it after its period was closed, it says why it is in this one (I-7). */
function PaidRow({ e, me, payer }: { e: BalanceEntry; me: string; payer?: { name: string; color: string } }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const bill = e.kind === 'commitment';
  return (
    <View testID="shared-purchase-row" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500">{formatDay(e.day, lang)}</Txt>
          <Chip label={t(bill ? 'fixed-cost' : 'receipt', lang)} sm />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
          <Txt style="meta" color={color['ink-2']}>{trStored(e.label, lang)}</Txt>
          {e.at && payer && <SharedMarker m={{ kind: 'added', name: payer.name, hue: payer.color, time: formatTime(e.at, lang) }} />}
        </View>
        {e.counts !== e.day && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{countedLate(bill ? 'due' : 'bought', formatDay(e.day, 'en'), lang)}</Txt>}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <MoneyText cents={e.amountCents} size="m" />
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <Txt style="small" color={color['ink-2']}>{t('your-share-2', lang)}</Txt>
          <MoneyText cents={e.shares[me] ?? 0} size="meta" color={color['ink-2']} />
        </View>
      </View>
    </View>
  );
}

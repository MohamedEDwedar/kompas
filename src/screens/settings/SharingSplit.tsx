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
import { SharedMarker } from '@/components/SharedMarker';
import { Tile } from '@/components/Tile';
import { ProgressBar } from '@/components/charts/ProgressBar';
import type { IconName } from '@/components/icons.gen';
import { categoryColor, useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { formatDay, formatTime } from '@/lib/dates';
import { useSharingSplit } from '@/hooks/useSharingSplit';
import { useSharing } from '@/hooks/useSharing';
import type { BalanceEntry, BalanceView } from '@/sharing/settle';
import { creditCameIn, cycleRange, markTransferSettled, owesYou, paidBy, sinceShared, transferFrom, transferTo, youOwe } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { t, trStored } from '@/i18n';

// prototype/parts/4d-shopping-sharing-screens.html Screen/SharingSplit, -Empty and -Owe (frames ?state=empty and ?state=owe in the demo).
// Who owes whom, your share of the period, the shared fixed costs, what the others paid and the settle-ups. Everything is computed on read
// (src/sharing/settle.ts). With three or more members the rows are netted pairs and the card never claims one bilateral debt.
const ICONS: Record<string, IconName> = { wonen: 'bank', verzekeringen: 'zap', abonnementen: 'globe' };

export function SharingSplit() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const { view, loading } = useSharingSplit();
  const { model } = useSharing();
  if (loading) return null;
  // No household (left while the screen was open, a stale route) reads as the empty state, with the header and its way back.
  const empty = !view || (!view.fixed.length && view.sinceDay == null && !view.settled.length);
  const listAll = !!view && isListed(view);
  // Marking a cost shared needs someone to share it with.
  const canShare = !!view && view.members.filter((m) => !m.removedAt).length > 1;
  const id = empty ? 'sharing-split-empty' : listAll ? 'sharing-split-group' : view!.proposals.length ? 'sharing-split-proposal' : demo && state === 'owe' ? 'sharing-split-owe' : 'sharing-split';
  return (
    <View testID={`screen-${id}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('household-2', lang), onPress: () => goBack(router, '/settings/household') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('shared-costs', lang)}</Txt>
        {empty ? (
          <EmptyState icon="scale" text={t('no-shared-costs-yet', lang)} paddingTop={96} action={canShare ? { label: t('mark-a-fixed-cost-as-shared', lang), onPress: () => router.push('/plan/fixed') } : undefined} />
        ) : (
          <Body view={view!} household={model?.household?.name ?? 'Thuis'} />
        )}
      </ScrollView>
    </View>
  );
}

/** More than one pair to settle (a netted household, or a member who left and still owes next to an active one): the card cannot name just one. */
const isListed = (v: BalanceView): boolean => v.netted || v.rows.filter((r) => r.cents !== 0).length > 1;

function Body({ view, household }: { view: BalanceView; household: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const names = new Map(view.members.map((m) => [m.id, m]));
  const myIncome = demo ? 285000 : names.get(view.me)?.splitIncomeCents ?? null; // the demo frame shows the prototype's € 2.850,00
  const settleFor = (r: BalanceView['rows'][number]) => {
    const proposal = view.proposals.find((p) => p.memberId === r.memberId);
    openSheet(r.cents > 0 ? 'share-settle' : 'share-settle-owe', demo ? undefined : { memberId: r.memberId, name: r.name, cents: Math.abs(r.cents), ...(proposal && { day: proposal.day, transactionId: proposal.transactionId, creditCents: proposal.amountCents }) });
  };
  // One balance card: the first row with something owed either way; with more than one pair (netted, or a member who left still owing) every row is listed under it.
  const listAll = isListed(view);
  const lead = listAll ? null : view.rows.find((r) => r.cents !== 0) ?? view.rows[0];
  const byPayer = new Map<string, BalanceEntry[]>();
  for (const e of [...view.entries].reverse()) if (e.kind === 'purchase' && e.payerId !== view.me) (byPayer.get(e.payerId) ?? byPayer.set(e.payerId, []).get(e.payerId)!).push(e);
  return (
    <>
      <Txt style="meta" color={color['ink-2']}>
        {trStored(household, lang)} · {view.period ? cycleRange(formatDay(view.period.start, 'en'), formatDay(view.period.end, 'en'), lang) : ''}
      </Txt>

      <Card padded={false} style={{ marginTop: 16, padding: 16 }} testID="balance-card">
        <Txt style="kicker" color={color['ink-2']}>
          {listAll ? t('net-balance', lang) : lead && lead.cents > 0 ? owesYou(lead.name, lang) : lead && lead.cents < 0 ? youOwe(lead.name, lang) : t('settled', lang)}
        </Txt>
        <MoneyText cents={listAll ? view.balanceCents : Math.abs(lead?.cents ?? 0)} size="xl" />
        {view.sinceDay && <Txt style="meta" color={color['ink-2']}>{sinceShared(formatDay(view.sinceDay, 'en'), view.purchaseCount, lang)}</Txt>}
        {!listAll && lead && lead.cents !== 0 && <Button label={t('settle-up', lang)} variant="primary" style={{ marginTop: 12 }} onPress={() => settleFor(lead)} />}
      </Card>
      {!listAll && view.proposals.map((p) => {
        const m = names.get(p.memberId);
        const row = view.rows.find((r) => r.memberId === p.memberId)!;
        return (
          <View key={p.transactionId} style={{ marginTop: 12 }}><List card>
            <Press testID="settle-proposal" onPress={() => settleFor(row)}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 }}>
                <Tile icon="check" color={color.brand} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt weight="500">{creditCameIn(formatCents(p.amountCents, { lang }), formatDay(p.day, 'en'), lang)}</Txt>
                  <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{markTransferSettled(m?.name ?? row.name, lang)}</Txt>
                </View>
                <RowChevron />
              </View>
            </Press>
          </List></View>
        );
      })}
      {listAll && (
        <View style={{ marginTop: 12 }}><List card>
          {view.rows.filter((r) => r.cents !== 0).map((r) => (
            <ListRow key={r.memberId} title={trStored(r.name, lang)} right={<><MoneyText cents={r.cents} size="m" sign="plus" /><RowChevron /></>} onPress={() => settleFor(r)} />
          ))}
        </List></View>
      )}

      <Card padded={false} style={{ marginTop: 12, paddingVertical: 12, paddingHorizontal: 16 }}>
        <KvRow k={t('shared-costs-this-period', lang)} v={<MoneyText cents={view.periodTotalCents} size="m" />} />
        <KvRow k={<Txt style="meta" weight="600" color={color.ink}>{t('your-share', lang)}</Txt>} v={<MoneyText cents={view.yourShareCents} size="l" />} />
        <ProgressBar fraction={view.periodTotalCents ? view.yourShareCents / view.periodTotalCents : 0} color={color.brand} />
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 6 }}>{t('safe-to-spend-on-today-uses-your-share', lang)}</Txt>
      </Card>

      <View style={{ marginTop: 12 }}><List card>
        <ListRow
          title={t('your-income-for-splitting', lang)}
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
                      <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{trStored(f.label, lang)}</Txt>
                      <View style={{ direction: 'ltr' }}><Chip label={f.ratio} sm /></View>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 4, marginTop: 2 }}>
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

      {[...byPayer].map(([payer, list]) => {
        const m = names.get(payer);
        return (
          <View key={payer}>
            <SectionHeader title={paidBy(m?.name ?? '', lang)} />
            <List card>
              {list.map((e) => (
                <View key={e.shareId} testID="shared-purchase-row" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Txt weight="500">{formatDay(e.day, lang)}</Txt>
                      <Chip label={t('purchases', lang)} sm />
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
                      <Txt style="meta" color={color['ink-2']}>{trStored(e.label, lang)}</Txt>
                      {e.at && m && <SharedMarker m={{ kind: 'added', name: m.name, hue: m.color, time: formatTime(e.at, lang) }} />}
                    </View>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <MoneyText cents={e.amountCents} size="m" />
                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      <Txt style="small" color={color['ink-2']}>{t('your-share-2', lang)}</Txt>
                      <MoneyText cents={e.shares[view.me] ?? 0} size="meta" color={color['ink-2']} />
                    </View>
                  </View>
                </View>
              ))}
            </List>
          </View>
        );
      })}

      {view.settled.length > 0 && (
        <>
          <SectionHeader title={t('settled', lang)} />
          <List card>
            {view.settled.map((s, i) => (
              <ListRow
                key={s.id ?? i} two tile={{ icon: 'check', color: color.brand }}
                title={s.outgoing ? transferTo(s.name, lang) : transferFrom(s.name, lang)}
                sub={s.transactionId != null ? `${formatDay(s.day, lang)} · ${t('matched-with-your-bank', lang)}` : formatDay(s.day, lang)}
                right={<MoneyText cents={s.amountCents} size="m" />}
              />
            ))}
          </List>
        </>
      )}
    </>
  );
}

import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { Avatar } from '@/components/Avatar';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { Chip } from '@/components/Chip';
import { Card } from '@/components/Card';
import { Button } from '@/components/Button';
import { NotFound } from '@/components/NotFound';
import { KvRow } from '@/components/KvRow';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { SeenList } from '@/components/SeenList';
import { YourShare } from '@/components/YourShare';
import { Sparkline } from '@/components/charts/Sparkline';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useFixedDetail } from '@/hooks/useFixedDetail';
import { t } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';
import { useDeactivateCommitment, useDeleteCommitment } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';
import { formatDay } from '@/lib/dates';
import { useStopSharing } from '@/hooks/useShareSplit';
import { stopSharingAsk } from '@/i18n/compose';

// prototype/parts/4b-extra-screens.html:188-209 Screen/PlanFixedDetail (Huur, the only commitment
// with a detail-screen reference so far).
export function PlanFixedDetail({ id }: { id: number }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const demoState = useSession((s) => (s.demo && (s.state === 'household' || s.state === 'shared') ? `-${s.state}` : ''));
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const deactivate = useDeactivateCommitment();
  const remove = useDeleteCommitment();
  const stop = useStopSharing();
  const { data: model } = useFixedDetail(id);

  // Demo: the prototype's toast. Real (Phase 2): out of the plan, then back to the list it came from.
  async function setInactive() {
    if (demo) return showToast(model!.inactiveToast);
    try {
      await deactivate.mutateAsync(id);
      toast(model!.inactiveToast);
      router.back();
    } catch (e) {
      log.error('plan.fixed deactivate failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  // Delete (auto-record): the fixed cost leaves the plan and Kompas does not add it again; a shared cost's split ends as it does for "no longer active".
  async function deleteIt() {
    if (demo) return showToast(t('fixed-cost-deleted', lang));
    try {
      await remove.mutateAsync(id);
      toast(t('fixed-cost-deleted', lang));
      router.back();
    } catch (e) {
      log.error('plan.fixed delete failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  // Stop sharing: the split is tombstoned (it syncs) and the cost is mine in full again.
  function stopSharingAsked() {
    const shared = model?.household?.shared;
    if (!shared) return;
    openDialog('share-stop', {
      title: stopSharingAsk(model!.label, lang),
      body: t('from-today-the-cost-is-yours-in-full-again-perio', lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        {
          label: t('stop-sharing', lang), variant: 'danger',
          onPress: async () => {
            closeDialog();
            try {
              if (!demo) await stop.mutateAsync(shared.shareId);
              toast(t('sharing-stopped', lang));
            } catch (e) {
              log.error('plan.fixed stop sharing failed', String(e));
              toast(t('couldn-t-save-try-again', lang));
            }
          },
        },
      ],
    });
  }

  if (model === undefined) return null; // still loading
  // An unknown id (a NaN or stale route param, a deleted commitment): the header stays so there is always
  // a way back, and the body says what happened with one button, like every other empty state.
  if (model === null) {
    return (
      <NotFound
        testID="screen-plan-fixed-detail"
        back={{ label: t('fixed-costs', lang), onPress: () => goBack(router, '/plan/fixed') }}
        icon="bank"
        text={t('this-fixed-cost-was-not-found', lang)}
        action={{ label: t('to-fixed-costs', lang), onPress: () => router.replace('/plan/fixed') }}
      />
    );
  }

  // "Bewerken": outside demo the sheet edits this commitment; the demo keeps the prototype's Disney+ sheet. A cost another member shared has no commitment here to edit.
  const edit = id < 0 ? undefined : () => openSheet('candidate', demo ? undefined : { ...model.candidate, id });
  const yearly = model.yearly;
  const seen = model.bankSeen !== false; // a quarterly or yearly cost the bank has never shown has no History and no Seen
  const frame = demoState || (demo ? (yearly ? (yearly.dueMonth ? '-yearly' : '-nomonth') : model.contract ? '-contract' : '') : '');
  return (
    <View testID={`screen-plan-fixed-detail${frame}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader
        back={{ label: t('fixed-costs', lang), onPress: () => goBack(router, '/plan/fixed') }}
        right={edit && <Button label={t('edit', lang)} variant="text" onPress={edit} />}
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
          <Avatar initials={model.initials} categoryKey={model.categoryKey} />
          <View>
            <Txt style="title">{model.label}</Txt>
            <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>
          </View>
        </View>

        <Card padded={false} style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16 }}>
          <KvRow k={t('amount', lang)} v={<MoneyText cents={model.amountCents} size="m" />} />
          {yearly && (
            <KvRow k={t('due-month', lang)} v={yearly.dueMonth != null ? <Txt style="meta">{yearly.dueMonth}</Txt>
              : edit ? <Press onPress={edit} hitSlop={12}><Txt style="section" weight="500" color={color.brand} textStyle={{ lineHeight: 24 }}>{t('month-unknown-edit', lang)}</Txt></Press> : <Txt style="meta">—</Txt>} />
          )}
          {yearly && <KvRow k={t('set-aside-per-month', lang)} v={<MoneyText cents={yearly.reserveCents} size="m" />} onPress={edit} />}
          {yearly?.calculated && <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 8 }}>{t('calculated-automatically-adjust-if-you-like', lang)}</Txt>}
          {model.status.text !== '' && <KvRow k={t('this-period', lang)} v={<Chip label={model.status.text} variant="status" status={model.status.tone} sm />} />}
          <KvRow k={t('category', lang)} v={<Chip label={model.categoryLabel} variant="category" categoryKey={model.categoryKey} sm />} />
        </Card>

        {model.household && (
          <>
            <SectionHeader title={t('household-2', lang)} />
            {model.household.shared && <YourShare cents={model.household.shared.yourShareCents} ratio={model.household.shared.ratio} others={model.household.shared.others} onStop={model.household.cost ? stopSharingAsked : undefined} />}
            {(model.household.cost || demo) && (
              <View style={model.household.shared ? { marginTop: 12 } : undefined}><List card>
                <ListRow
                  two={!model.household.shared}
                  tile={model.household.shared ? undefined : { icon: 'scale', color: categoryColor(CATEGORY_KEY.savings) }}
                  title={t(model.household.shared ? 'change-the-split' : 'mark-as-shared', lang)}
                  sub={model.household.shared ? undefined : t('split-it-with-the-household', lang)}
                  chevron
                  onPress={() => openSheet('share-split', demo ? undefined : { cost: model.household!.cost })}
                />
              </List></View>
            )}
          </>
        )}

        {seen && <SectionHeader title={t('history', lang)} />}
        {seen && <Card padded={false} style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
          {/* prototype/parts/7b-extra-js.html:39 spark(..., 340, 60, 'var(--cat-wonen)') — 340 is also
              the real content width here (412 screen − 2×20 space.screen − 2×16 card padding). */}
          <Sparkline points={model.series} width={340} height={60} color={categoryColor(model.categoryKey)} />
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{model.seriesCaption}</Txt>
        </Card>}

        <SectionHeader title={t('contract', lang)} />
        {/* prototype: ContractSection — the optional contract facts; a fixed cost with none offers to add them. */}
        {model.contract ? (
          <Card padded={false} style={{ paddingVertical: 12, paddingHorizontal: 16 }}>
            {model.contract.typeLabel && <KvRow k={t('type', lang)} v={<Txt style="meta">{model.contract.typeLabel}</Txt>} />}
            {model.contract.provider && <KvRow k={t('provider', lang)} v={<Txt style="meta">{model.contract.provider}</Txt>} />}
            {model.contract.startDate && <KvRow k={t('start-date', lang)} v={<Txt style="meta">{formatDay(model.contract.startDate, lang, { year: true })}</Txt>} />}
            <KvRow k={t('end-date', lang)} v={<Txt style="meta">{model.contract.endDate ? formatDay(model.contract.endDate, lang, { year: true }) : t('no-end-date', lang)}</Txt>} />
            {model.contract.noticeBy && <KvRow k={t('notice-by', lang)} v={<Chip label={formatDay(model.contract.noticeBy, lang, { year: true })} variant="status" status={model.contract.status === 'expiring' || model.contract.status === 'deadline_passed' ? 'tight' : 'fine'} sm />} />}
            {model.contract.notes && <KvRow k={t('notes', lang)} v={<Txt style="meta">{model.contract.notes}</Txt>} />}
          </Card>
        ) : (
          <List card>
            <ListRow two tile={{ icon: 'file', color: categoryColor('contracten') }} title={t('add-contract-details', lang)} sub={t('type-provider-end-date-notice', lang)} chevron={!!edit} onPress={edit} />
          </List>
        )}

        {seen && <SectionHeader title={t('seen', lang)} />}
        {seen && <SeenList rows={model.history.map((h) => ({ date: h.date, cents: h.amountCents }))} />}

        {id > 0 && <Button
          label={t('no-longer-active', lang)}
          variant="text"
          color={color.over}
          padding={0}
          style={{ marginTop: 24, alignSelf: 'flex-start' }}
          onPress={() => openDialog('inactive', {
            title: model.inactiveTitle,
            body: t('the-fixed-cost-is-removed-from-your-plan-earlier', lang),
            actions: [
              { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
              { label: t('no-longer-active', lang), variant: 'danger', onPress: () => { closeDialog(); void setInactive(); } },
            ],
          })}
        />}
        {id > 0 && <Button
          label={t('delete-fixed-cost', lang)}
          variant="text"
          color={color.over}
          padding={0}
          style={{ marginTop: 8, alignSelf: 'flex-start' }}
          onPress={() => openDialog('delete-fixed', {
            title: t('delete-this-fixed-cost', lang),
            body: t('it-is-removed-from-your-plan-and-kompas-will-not', lang),
            actions: [
              { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
              { label: t('delete', lang), variant: 'danger', onPress: () => { closeDialog(); void deleteIt(); } },
            ],
          })}
        />}
      </ScrollView>
    </View>
  );
}

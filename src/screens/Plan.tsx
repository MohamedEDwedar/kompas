import { useState } from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { TabScreen } from '@/components/TabScreen';
import { SectionHeader } from '@/components/SectionHeader';
import { Chip } from '@/components/Chip';
import { ConfirmCard } from '@/components/ConfirmCard';
import { EmptyState } from '@/components/EmptyState';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { usePlan } from '@/hooks/usePlan';
import type { CandidateModel } from '@/components/ConfirmCard';
import { t } from '@/i18n';
import { viewAll, fixedCostsCount, incomeCount, senders } from '@/i18n/compose';
import { useConfirmCandidate, useDismissCandidate } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';

// prototype/parts/3-scan-plan.html's `.row .tile` colour: every "Je plan" row but Budgetten reads its
// colour from a `--cat-*` category token; Budgetten alone uses `--color-brand` (usePlan.ts's own
// colorKey:'brand'), which lives in `color`, not `category` — categoryColor()'s fallback would silently
// paint it 'overig' grey instead, so brand is special-cased here.
function tileColor(colorKey: string, brand: string) {
  return colorKey === 'brand' ? brand : categoryColor(colorKey);
}

// prototype/parts/3-scan-plan.html Screen/Plan (79-104) + Screen/Plan-Empty (70-78/`state=empty`).
export function Plan() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { color } = useTheme();
  const { data: model } = usePlan();
  const openSheet = useOverlay((s) => s.openSheet);
  const showToast = useOverlay((s) => s.showToast);
  const confirmMut = useConfirmCandidate();
  const dismissMut = useDismissCandidate();
  const demo = useSession((s) => s.demo);
  const [goneIds, setGoneIds] = useState<Set<number>>(new Set());
  // The demo collapses the row at once (the prototype); outside demo the write refetches the list, which drops it.
  const hide = (ids: number[]) => { if (demo) setGoneIds((prev) => { const next = new Set(prev); ids.forEach((id) => next.add(id)); return next; }); };

  if (!model) return null;

  // Real: the choice is stored first (the toast follows the write); the demo only collapses and toasts.
  function store(c: CandidateModel, run: (v: { kind: 'commitment' | 'income'; id: number }) => Promise<unknown>, done: string) {
    hide([c.id]);
    if (demo) return showToast(t(done, lang));
    run({ kind: c.kind ?? 'commitment', id: c.id }).then(
      () => showToast(t(done, lang)),
      (e) => { log.error('plan.confirm failed', String(e)); showToast(t('couldn-t-save-try-again', lang)); },
    );
  }
  const confirm = (c: CandidateModel) => store(c, confirmMut.mutateAsync, 'confirmed');
  const dismiss = (c: CandidateModel) => store(c, dismissMut.mutateAsync, 'dismissed');

  return (
    <TabScreen testID={state ? `screen-plan-${state}` : 'screen-plan'} title={t('plan', lang)}>
      <SectionHeader
        title={t('to-confirm', lang)}
        first
        link={model.empty ? undefined : { label: viewAll(model.counts.fixed + model.counts.income, lang), onPress: () => router.push('/plan/confirm') }}
      />
      {model.empty ? (
        <EmptyState
          icon="upload"
          text={t('after-importing-i-will-find-your-fixed-costs-her', lang)}
          action={{ label: t('import-camt', lang), onPress: () => router.push('/settings/import') }}
          paddingTop={24}
          paddingBottom={24}
        />
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Chip variant="count" icon="bank" label={fixedCostsCount(model.counts.fixed, lang)} onPress={() => router.push('/plan/confirm')} />
            <Chip variant="count" icon="cash" label={incomeCount(model.counts.income, lang)} onPress={() => router.push('/plan/confirm')} />
            <Chip variant="count" icon="chat" label={senders(model.counts.senders, lang)} onPress={() => router.push('/plan/confirm?filter=mail')} />
          </View>
          {model.preview.map((c) => (
            <ConfirmCard
              key={c.id}
              c={c}
              gone={goneIds.has(c.id)}
              onConfirm={() => confirm(c)}
              onDismiss={() => dismiss(c)}
              onEdit={() => openSheet('candidate', { ...(!demo && { kind: c.kind ?? 'commitment', id: c.id, confirmed: false }), name: c.name, amountCents: c.amountCents, cadence: c.cadence, day: c.day, categoryLabel: c.categoryLabel, categoryKey: c.categoryKey, seen: c.seen })}
            />
          ))}
        </>
      )}

      <SectionHeader title={t('your-plan', lang)} />
      <List card>
        {(model.empty ? model.rows.slice(0, 5) : model.rows).map((r) => (
          <ListRow
            key={r.key}
            title={r.label}
            tile={{ icon: r.icon, color: tileColor(r.colorKey, color.brand) }}
            value={model.empty ? t('nothing-yet', lang) : r.value}
            chevron={!model.empty}
            onPress={model.empty ? undefined : () => router.push(r.route as Href)}
          />
        ))}
      </List>
    </TabScreen>
  );
}

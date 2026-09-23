import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Tile } from '@/components/Tile';
import { Chip } from '@/components/Chip';
import { Button } from '@/components/Button';
import { ConfirmCard } from '@/components/ConfirmCard';
import { SenderCard } from '@/components/SenderCard';
import { EmptyState } from '@/components/EmptyState';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useConfirmQueue } from '@/hooks/useConfirmQueue';
import { t } from '@/i18n';
import { toConfirm, sendersFound, senderAdded, tabBadge } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/3-scan-plan.html Screen/PlanConfirm (fixed/income queue) and
// prototype/parts/4b-extra-screens.html Screen/PlanConfirm-Senders (`?filter=mail`) — one route,
// two very different bodies, same as Plan.tsx's own `state` variant (Ruling N: state/filter is per-route).
export function PlanConfirm() {
  const router = useRouter();
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  const isMail = filter === 'mail';
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { data: model } = useConfirmQueue();
  const { openSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const [goneIds, setGoneIds] = useState<Set<number>>(new Set());
  // Only the demo collapses a row on confirm/dismiss: outside demo nothing is stored yet (review M5), so the
  // row stays while the toast says so.
  const hide = (ids: number[]) => { if (demo) setGoneIds((prev) => { const next = new Set(prev); ids.forEach((id) => next.add(id)); return next; }); };

  if (!model) return null;

  function confirm(id: number) {
    hide([id]);
    showToast(t('bevestigd', lang));
  }
  function dismiss(id: number) {
    hide([id]);
    showToast(t('genegeerd', lang));
  }
  // prototype/parts/7-js.html confirmAllSure(): collapses every not-yet-gone `sure` candidate and toasts
  // once per row (the shared toast debounces to one visible message) — a single toast here is the same
  // end state with one call instead of N.
  function confirmAllSure() {
    const sureIds = model!.rows.filter((r) => r.sure && !goneIds.has(r.id)).map((r) => r.id);
    if (sureIds.length === 0) return;
    hide(sureIds);
    showToast(t('bevestigd', lang));
  }

  const fixedFilter = model.filters[0];
  const incomeFilter = model.filters[1];
  const allConfirmed = model.empty || model.rows.every((r) => goneIds.has(r.id));

  return (
    <View testID={isMail ? 'screen-plan-confirm-mail' : 'screen-plan-confirm'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {isMail ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
              <Tile icon="chat" color={categoryColor('verzekeringen')} />
              <Txt style="title">{sendersFound(model.senders.length, lang)}</Txt>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <Chip variant="filter" label={`${fixedFilter.label} · ${fixedFilter.n}`} onPress={() => router.push('/plan/confirm')} />
              <Chip variant="filter" label={`${incomeFilter.label} · ${incomeFilter.n}`} />
              <Chip variant="filter" pressed label={tabBadge('E-mail', model.senders.length, lang)} />
            </View>
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('alleen-onderwerp-en-afzender-zijn-gelezen-bij-be', lang)}</Txt>
            {model.senders.map((s) => (
              <SenderCard
                key={s.id}
                name={s.name}
                initials={s.initials}
                avatarKey={s.avatarKey}
                meta={s.meta}
                onAdd={() => showToast(senderAdded(s.ordersRead, lang))}
                onBlock={() => showToast(t('afzender-geblokkeerd', lang))}
              />
            ))}
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
              <Tile icon="check" color={categoryColor('abonnementen')} />
              <Txt style="title">{toConfirm(fixedFilter.n + incomeFilter.n, lang)}</Txt>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Chip variant="filter" pressed label={`${fixedFilter.label} · ${fixedFilter.n}`} />
              <Chip variant="filter" label={`${incomeFilter.label} · ${incomeFilter.n}`} />
            </View>
            <Button label={model.confirmAllLabel} variant="secondary" style={{ marginTop: 16 }} onPress={confirmAllSure} />
            {model.rows.map((c) => (
              <ConfirmCard
                key={c.id}
                c={c}
                gone={goneIds.has(c.id)}
                onConfirm={() => confirm(c.id)}
                onDismiss={() => dismiss(c.id)}
                onEdit={() => openSheet('candidate', { name: c.name, amountCents: c.amountCents, cadence: c.cadence, day: c.day, categoryLabel: c.categoryLabel, categoryKey: c.categoryKey, seen: c.seen })}
              />
            ))}
            {allConfirmed && <EmptyState icon="check" text={t('alles-bevestigd-nieuwe-posten-verschijnen-hier-v', lang)} />}
          </>
        )}
      </ScrollView>
    </View>
  );
}

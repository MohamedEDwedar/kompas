import { CATEGORY_KEY } from '@/lib/categoryKeys';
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
import { useBlockSender, useConfirmAllSure, useConfirmCandidate, useConfirmSender, useDismissCandidate } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';
import type { CandidateModel } from '@/components/ConfirmCard';
import { formatCount } from '@/lib/money';

const kindOf = (c: CandidateModel) => c.kind ?? 'commitment';
const keyOf = (c: CandidateModel) => c.key ?? `${kindOf(c)}:${c.id}`;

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
  const openSheet = useOverlay((s) => s.openSheet);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const confirmMut = useConfirmCandidate();
  const dismissMut = useDismissCandidate();
  const confirmAllMut = useConfirmAllSure();
  const confirmSenderMut = useConfirmSender();
  const blockSenderMut = useBlockSender();
  const [goneKeys, setGoneKeys] = useState<Set<string>>(new Set());
  // Outside demo the chips filter the queue (fixed costs or income); the demo shows the prototype's list.
  const [only, setOnly] = useState<'commitment' | 'income'>('commitment');
  const hide = (keys: string[]) => setGoneKeys((prev) => { const next = new Set(prev); keys.forEach((k) => next.add(k)); return next; });

  if (!model) return null;

  // Phase 6c: outside demo a proposed sender is confirmed (read from now on) or blocked (never proposed again).
  const mailAction = (run: () => Promise<string>) => run().then(toast, (e) => { log.error('mail.sender failed', String(e)); toast(t('couldn-t-save-try-again', lang)); });

  // Demo: the prototype's collapse and toast. Real (Phase 2): the choice is stored first; the row collapses
  // right away and the list refetches after the write.
  const store = (p: Promise<unknown>) => p.catch((e) => { log.error('plan.confirm failed', String(e)); toast(t('couldn-t-save-try-again', lang)); });
  function confirm(c: CandidateModel) {
    hide([keyOf(c)]);
    if (!demo) void store(confirmMut.mutateAsync({ kind: kindOf(c), id: c.id }));
    toast(t('confirmed', lang));
  }
  function dismiss(c: CandidateModel) {
    hide([keyOf(c)]);
    if (!demo) void store(dismissMut.mutateAsync({ kind: kindOf(c), id: c.id }));
    toast(t('dismissed', lang));
  }
  // prototype/parts/7-js.html confirmAllSure(): collapses every not-yet-gone `sure` candidate and toasts
  // once per row (the shared toast debounces to one visible message) — a single toast here is the same
  // end state with one call instead of N.
  function confirmAllSure() {
    const sure = model!.rows.filter((r) => r.sure && !goneKeys.has(keyOf(r))).map(keyOf);
    if (sure.length === 0) return;
    hide(sure);
    if (!demo) void store(confirmAllMut.mutateAsync());
    toast(t('confirmed', lang));
  }

  const rows = demo ? model.rows : model.rows.filter((r) => kindOf(r) === only);
  const fixedFilter = model.filters[0];
  const incomeFilter = model.filters[1];
  const allConfirmed = rows.length === 0 || rows.every((r) => goneKeys.has(keyOf(r)));

  return (
    <View testID={isMail ? 'screen-plan-confirm-mail' : 'screen-plan-confirm'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {isMail ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
              <Tile icon="chat" color={categoryColor(CATEGORY_KEY.insurance)} />
              <Txt style="title">{sendersFound(model.senders.length, lang)}</Txt>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <Chip variant="filter" label={`${fixedFilter.label} · ${formatCount(fixedFilter.n, { lang })}`} onPress={() => router.push('/plan/confirm')} />
              <Chip variant="filter" label={`${incomeFilter.label} · ${formatCount(incomeFilter.n, { lang })}`} />
              <Chip variant="filter" pressed label={tabBadge('E-mail', model.senders.length, lang)} />
            </View>
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('only-subject-and-sender-were-read-on-confirming-', lang)}</Txt>
            {model.senders.map((s) => (
              <SenderCard
                key={s.id}
                name={s.name}
                initials={s.initials}
                avatarKey={s.avatarKey}
                meta={s.meta}
                onAdd={() => (demo ? showToast(senderAdded(s.ordersRead, lang)) : void mailAction(() => confirmSenderMut.mutateAsync(s.id).then((r) => senderAdded(r.parsed, lang))))}
                onBlock={() => (demo ? showToast(t('sender-blocked', lang)) : void mailAction(() => blockSenderMut.mutateAsync(s.id).then(() => t('sender-blocked', lang))))}
              />
            ))}
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
              <Tile icon="check" color={categoryColor(CATEGORY_KEY.subscriptions)} />
              <Txt style="title">{toConfirm(fixedFilter.n + incomeFilter.n, lang)}</Txt>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Chip variant="filter" pressed={demo || only === 'commitment'} label={`${fixedFilter.label} · ${formatCount(fixedFilter.n, { lang })}`} onPress={demo ? undefined : () => setOnly('commitment')} />
              <Chip variant="filter" pressed={!demo && only === 'income'} label={`${incomeFilter.label} · ${formatCount(incomeFilter.n, { lang })}`} onPress={demo ? undefined : () => setOnly('income')} />
            </View>
            {model.confirmAllLabel ? <Button label={model.confirmAllLabel} variant="secondary" style={{ marginTop: 16 }} onPress={confirmAllSure} /> : null}
            {rows.map((c) => (
              <ConfirmCard
                key={keyOf(c)}
                c={c}
                gone={goneKeys.has(keyOf(c))}
                onConfirm={() => confirm(c)}
                onDismiss={() => dismiss(c)}
                onEdit={() => openSheet('candidate', { kind: kindOf(c), id: c.id, name: c.name, amountCents: c.amountCents, cadence: c.cadence, day: c.day, categoryLabel: c.categoryLabel, categoryKey: c.categoryKey, seen: c.seen })}
              />
            ))}
            {allConfirmed && <EmptyState icon="check" text={t('all-confirmed-new-items-will-appear-here-by-them', lang)} />}
          </>
        )}
      </ScrollView>
    </View>
  );
}

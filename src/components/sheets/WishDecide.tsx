import { useMemo, useRef } from 'react';
import { View } from 'react-native';
import { demoAsked } from '@/data/demo/afford';
import { affordLines } from '@/hooks/affordLines';
import { useAffordAnswer, useAffordView } from '@/hooks/useAfford';
import { useCategories } from '@/hooks/useCategories';
import { useBuy, useDecideWish, useUndoBought } from '@/hooks/usePlanWrites';
import { t } from '@/i18n';
import { boughtAs, moreDaysUntil, savedAsWishOn, wishTitle } from '@/i18n/compose';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { useTheme } from '@/lib/theme';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { Button } from '../Button';
import { Txt } from '../primitives/Txt';
import { useSheetSticky } from '../Sheet';
import { AffordNeed, Verdict } from '../Verdict';

export interface WishDecideProps { wishId?: number; label?: string; amountCents?: number; yourCents?: number | null; goalId?: number | null; categoryKey?: string | null; createdAt?: string; saving?: boolean }
/**
 * Sheet/WishDecide and -Saving (prototype plan-sheets.html, UI spec 5.11): a wish, what "Can I afford it?" says of it today, and what the owner does with it. The
 * buttons do not wait for the answer. Without props the demo's frames: Sneakers, or (`saving`) the wish of a saving plan.
 */
export function WishDecide({ saving = false, ...given }: WishDecideProps) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet), showToast = useOverlay((s) => s.showToast), hideToast = useOverlay((s) => s.hideToast);
  const decide = useDecideWish(), buy = useBuy(), undo = useUndoBought();
  const { data: categories } = useCategories();
  const frame = demoAsked(saving ? 'saving' : 'wish');
  const w: WishDecideProps = demo && given.label == null ? { label: frame.name, amountCents: frame.amountCents, goalId: saving ? 90 : null, categoryKey: saving ? null : CATEGORY_KEY.clothing, createdAt: '2026-09-06T08:00:00.000Z' } : given;
  const category = categories?.find((c) => c.key === w.categoryKey)?.label;

  const state = useAffordView(null, saving ? 'saving' : undefined), { view } = state;
  // Your part of the price, as it was when the wish was saved; the bank and the till ask for all of it.
  const choice = useMemo(() => (w.yourCents == null ? null : { mode: 'custom' as const, yourCents: w.yourCents }), [w.yourCents]);
  const answer = useAffordAnswer(state, w.amountCents ?? null, choice, w.goalId ?? null);
  const lines = useMemo(() => (answer && view?.ready ? affordLines(answer.result, { lang, today: view.today, day: view.day, savingCents: answer.saving?.monthlyCents, brief: true }) : []), [answer, view, lang]);

  const busy = useRef(false);
  async function run(write: () => Promise<{ text: string; undo?: () => Promise<unknown> }>) {
    if (busy.current) return;
    busy.current = true;
    try {
      const done = await write();
      if (useOverlay.getState().sheet?.id === 'decide') closeSheet();
      const back = done.undo;
      showToast(done.text, back && { label: t('undo', lang), onPress: () => { hideToast(); back().catch(failed); } });
    } catch (e) { failed(e); } finally { busy.current = false; }
  }
  function failed(e: unknown) {
    log.error('wishlist.decide failed', e instanceof Error ? e.name : 'Error');
    showToast(t('couldn-t-save-try-again', lang));
  }
  const store = !demo && w.wishId != null ? w.wishId : null;
  const bought = () => run(async () => {
    const b = store == null ? null : await buy.mutateAsync({ wishId: store });
    return { text: category ? boughtAs(category, lang) : t('bought', lang), undo: async () => { if (b) await undo.mutateAsync(b); } };
  });
  const choose = (outcome: 'dropped' | 'wait' | 'stop') => run(async () => {
    const next = store == null ? '2026-09-20' : await decide.mutateAsync({ id: store, outcome });
    return { text: outcome === 'wait' ? moreDaysUntil(7, formatDay(next ?? '', 'en'), lang) : t(outcome === 'stop' ? 'saving-stopped' : 'let-it-go', lang) };
  });

  useSheetSticky(
    <>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}><Button label={t('bought', lang)} variant="primary" onPress={() => { void bought(); }} /></View>
        <View style={{ flex: 1 }}><Button label={t('let-it-go', lang)} variant="secondary" onPress={() => { void choose('dropped'); }} /></View>
      </View>
      {w.goalId != null
        ? <Button label={t('stop-saving', lang)} variant="text" style={{ width: '100%', marginTop: 8 }} onPress={() => { void choose('stop'); }} />
        : <Button label={t('7-more-days', lang)} variant="text" style={{ width: '100%', marginTop: 8 }} onPress={() => { void choose('wait'); }} />}
    </>,
  );

  return (
    <>
      <Txt style="title">{w.label != null && w.amountCents != null ? wishTitle(w.label, w.amountCents, lang) : t('wishes', lang)}</Txt>
      {w.createdAt && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{savedAsWishOn(formatDay(amsterdamDay(new Date(w.createdAt)), 'en'), lang)}</Txt>}
      {view && !view.ready && <AffordNeed view={view} />}
      {answer && <Verdict word={answer.result.answer} lines={lines} />}
      {answer && answer.saving && answer.result.savedCents > 0 && (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('if-you-stop-or-let-it-go-what-you-put-aside-stay', lang)}</Txt>
      )}
      {state.status === 'error' && (
        <>
          <Txt textStyle={{ marginTop: 20 }}>{t('kompas-could-not-work-this-out-try-again', lang)}</Txt>
          <Button label={t('try-again', lang)} variant="text" onPress={state.retry} />
        </>
      )}
    </>
  );
}

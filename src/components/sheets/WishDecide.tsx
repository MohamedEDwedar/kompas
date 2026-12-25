import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { Verdict } from '../Verdict';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { wishTitle, savedAsWishOn, moreDaysUntil, boughtAs } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';
import { useDecideWish } from '@/hooks/usePlanWrites';
import { useToday } from '@/hooks/useToday';
import { useCategories } from '@/hooks/useCategories';
import { checkVerdict } from '@/hooks/usePurchaseCheck';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { log } from '@/lib/log';

// prototype/parts/5-sheets.html:132-143 Sheet/WishDecide. Demo mode: no props (matches Wish/Check's own
// zero-prop precedent) — the three verdict lines are the literal dictionary ids for the prototype's own
// "3,5 dag" text rather than calling daysOfAllowance(3.5, ...): that composer always renders 2 decimals
// (DAYS_FMT in i18n/compose.ts), so daysOfAllowance(3.5) would print "3,50", not the prototype's literal
// "3,5" — a one-off copy inconsistency between this static sheet and Check's live-computed verdict
// (deviation noted in the task report, ruling 0).
//
// Outside demo (Phase 6b, §15.5) the sheet shows the pressed wish, when it was parked and a fresh check against
// today's figures; Gekocht / Laten gaan / Nog 7 dagen store the choice (a bought wish's debit is linked at sync).
export function WishDecide({ wishId, label, amountCents, categoryKey, createdAt }: { wishId?: number; label?: string; amountCents?: number; categoryKey?: string | null; createdAt?: string; yourCents?: number | null; goalId?: number | null; saving?: boolean }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const decide = useDecideWish();
  const { data: today } = useToday();
  const { data: allCategories } = useCategories();
  const verdict = demo ? null : checkVerdict(today, amountCents ?? null, categoryKey, lang);
  const categoryLabel = allCategories?.find((c) => c.key === categoryKey)?.label ?? null;

  async function choose(outcome: 'bought' | 'dropped' | 'wait') {
    closeSheet();
    if (demo || wishId == null) {
      return showToast(outcome === 'bought' ? t('bought-recorded-as-clothing', lang) : outcome === 'dropped' ? t('let-it-go', lang) : moreDaysUntil(7, '20 Sep', lang));
    }
    try {
      const next = await decide.mutateAsync({ id: wishId, outcome });
      toast(outcome === 'bought' ? (categoryLabel ? boughtAs(categoryLabel, lang) : t('bought', lang)) : outcome === 'dropped' ? t('let-it-go', lang) : moreDaysUntil(7, formatDay(next ?? '', 'en'), lang));
    } catch (e) {
      log.error('wishlist.decide failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(
    <>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}><Button label={t('bought', lang)} variant="primary" onPress={() => { void choose('bought'); }} /></View>
        <View style={{ flex: 1 }}><Button label={t('let-it-go', lang)} variant="secondary" onPress={() => { void choose('dropped'); }} /></View>
      </View>
      <Button label={t('7-more-days', lang)} variant="text" style={{ width: '100%', marginTop: 8 }} onPress={() => { void choose('wait'); }} />
    </>,
  );

  return (
    <>
      {demo ? (
        <>
          <Txt style="title">{wishTitle('Sneakers', 8000, lang)}</Txt>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{savedAsWishOn('6 Sep', lang)}</Txt>
          <Verdict
            word={"yes"}
            lines={([
              t('that-s-3-5-days-of-left-to-spend', lang),
              t('clothing-would-then-be-at-eur-176-of-eur-150', lang),
              t('then-eur-16-per-day-until-payday', lang),
            ]) as never}
          />
        </>
      ) : (
        <>
          <Txt style="title">{label != null && amountCents != null ? wishTitle(label, amountCents, lang) : t('wishes', lang)}</Txt>
          {createdAt && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{savedAsWishOn(formatDay(amsterdamDay(new Date(createdAt)), 'en'), lang)}</Txt>}
          {verdict && <Verdict word={verdict.word as never} lines={verdict.lines as never} />}
        </>
      )}
    </>
  );
}

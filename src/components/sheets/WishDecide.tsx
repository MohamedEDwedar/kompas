import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { Verdict } from '../Verdict';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { wishTitle, parkedOn, moreDaysUntil, boughtAs } from '@/i18n/compose';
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
export function WishDecide({ wishId, label, amountCents, categoryKey, createdAt }: { wishId?: number; label?: string; amountCents?: number; categoryKey?: string | null; createdAt?: string }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast: toast } = useOverlay();
  const showToast = useActionToast();
  const decide = useDecideWish();
  const { data: today } = useToday();
  const { data: allCategories } = useCategories();
  const verdict = demo ? null : checkVerdict(today, amountCents ?? null, categoryKey, lang);
  const categoryLabel = allCategories?.find((c) => c.key === categoryKey)?.label ?? null;

  async function choose(outcome: 'bought' | 'dropped' | 'wait') {
    closeSheet();
    if (demo || wishId == null) {
      return showToast(outcome === 'bought' ? t('gekocht-genoteerd-als-kleding', lang) : outcome === 'dropped' ? t('laten-gaan', lang) : moreDaysUntil(7, '20 sep', lang));
    }
    try {
      const next = await decide.mutateAsync({ id: wishId, outcome });
      toast(outcome === 'bought' ? (categoryLabel ? boughtAs(categoryLabel, lang) : t('gekocht', lang)) : outcome === 'dropped' ? t('laten-gaan', lang) : moreDaysUntil(7, formatDay(next ?? '', 'nl'), lang));
    } catch (e) {
      log.error('wishlist.decide failed', String(e));
      toast(t('opslaan-mislukt-probeer-het-opnieuw', lang));
    }
  }

  useSheetSticky(
    <>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}><Button label={t('gekocht', lang)} variant="primary" onPress={() => { void choose('bought'); }} /></View>
        <View style={{ flex: 1 }}><Button label={t('laten-gaan', lang)} variant="secondary" onPress={() => { void choose('dropped'); }} /></View>
      </View>
      <Button label={t('nog-7-dagen', lang)} variant="text" style={{ width: '100%', marginTop: 8 }} onPress={() => { void choose('wait'); }} />
    </>,
  );

  return (
    <>
      {demo ? (
        <>
          <Txt style="title">{wishTitle('Sneakers', 8000, lang)}</Txt>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{parkedOn('6 sep', lang)}</Txt>
          <Verdict
            word="fits"
            lines={[
              t('dit-is-3-5-dag-van-je-dagbudget', lang),
              t('kleding-staat-dan-op-eur-176-van-eur-150', lang),
              t('daarna-eur-16-per-dag-tot-salaris', lang),
            ]}
          />
        </>
      ) : (
        <>
          <Txt style="title">{label != null && amountCents != null ? wishTitle(label, amountCents, lang) : t('wensenlijst', lang)}</Txt>
          {createdAt && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{parkedOn(formatDay(amsterdamDay(new Date(createdAt)), 'nl'), lang)}</Txt>}
          {verdict && <Verdict word={verdict.word} lines={verdict.lines} />}
        </>
      )}
    </>
  );
}

import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { Verdict } from '../Verdict';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { wishTitle, parkedOn, moreDaysUntil } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/5-sheets.html:132-143 Sheet/WishDecide. Demo mode: no props (matches Wish/Check's own
// zero-prop precedent) — the three verdict lines are the literal dictionary ids for the prototype's own
// "3,5 dag" text rather than calling daysOfAllowance(3.5, ...): that composer always renders 2 decimals
// (DAYS_FMT in i18n/compose.ts), so daysOfAllowance(3.5) would print "3,50", not the prototype's literal
// "3,5" — a one-off copy inconsistency between this static sheet and Check's live-computed verdict
// (deviation noted in the task report, ruling 0).
//
// Outside demo the Sneakers title, its "geparkeerd op 6 sep" line and the three verdict lines are the
// demo's own: the sheet titles the pressed wish (PlanWishlist passes label/amount) and shows no verdict.
export function WishDecide({ label, amountCents }: { label?: string; amountCents?: number }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();

  useSheetSticky(
    <>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}><Button label={t('gekocht', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('gekocht-genoteerd-als-kleding', lang)); }} /></View>
        <View style={{ flex: 1 }}><Button label={t('laten-gaan', lang)} variant="secondary" onPress={() => { closeSheet(); showToast(t('laten-gaan', lang)); }} /></View>
      </View>
      <Button label={t('nog-7-dagen', lang)} variant="text" style={{ width: '100%', marginTop: 8 }} onPress={() => { closeSheet(); showToast(moreDaysUntil(7, '20 sep', lang)); }} />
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
        <Txt style="title">{label != null && amountCents != null ? wishTitle(label, amountCents, lang) : t('wensenlijst', lang)}</Txt>
      )}
    </>
  );
}

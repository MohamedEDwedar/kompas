import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t, trStored } from '@/i18n';
import { typicalAndMedian } from '@/i18n/compose';
import { formatCents, prefillAmount } from '@/lib/money';
import { useActionToast } from '@/hooks/useActionToast';
import { useSetBudgetLimit } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';

// prototype/parts/5b-extra-sheets.html Sheet/BudgetEdit (§5.11, §12 item 17): Plan → Budgetten's row → its limit.
// The bare sheet (`?sheet=sh-budget`) is the prototype's own default, Boodschappen.
export function BudgetEdit({ categoryId, label = 'Boodschappen', referenceCents = 42000, medianCents = 54000, limitCents = 48000 }: {
  categoryId?: number;
  label?: string;
  referenceCents?: number | null;
  medianCents?: number | null;
  limitCents?: number;
} = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const save = useSetBudgetLimit();
  const [cents, setCents] = useState<number | null>(limitCents);
  const [error, setError] = useState<string | null>(null);
  const whole = (c: number | null | undefined) => (c != null ? formatCents(c, { lang, whole: true }) : '—');

  async function onSave() {
    if (demo || categoryId == null) { closeSheet(); return showToast(t('saved', lang)); }
    if (cents == null || cents <= 0) return setError(t('enter-an-amount', lang));
    closeSheet();
    try {
      await save.mutateAsync({ categoryId, limitCents: cents });
      toast(t('saved', lang));
    } catch (e) {
      log.error('plan.budget save failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{trStored(label, lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{typicalAndMedian(whole(referenceCents), whole(medianCents), lang)}</Txt>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('limit-per-period', lang)}</Txt>
        <AmountInput valueCents={cents} initialText={prefillAmount(limitCents, { lang, whole: true })} onChange={(c) => { setCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
    </>
  );
}

import { useState } from 'react';
import { Txt } from '../primitives/Txt';
import { FieldShell } from '../primitives/Field';
import { AmountInput } from '../AmountInput';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useSaveIncome, useShareSplitSetup } from '@/hooks/useShareSplit';
import { log } from '@/lib/log';
import { t } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareIncome: my own income for splitting, from Shared costs. A member who owns
// no shared cost has no split sheet to enter it in; By income needs it from everyone. Starts from the main income source per month.
export function ShareIncome() {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const setup = useShareSplitSetup().data;
  const save = useSaveIncome();
  const mine = setup?.members.find((m) => m.id === setup.me)?.splitIncomeCents ?? setup?.mainIncomeCents ?? null;
  const [income, setIncome] = useState<number | null | undefined>(undefined); // undefined: not touched
  const value = income !== undefined ? income : mine;

  async function onSave() {
    if (demo || value == null) { closeSheet(); return showToast(t('saved', lang)); }
    try {
      await save.mutateAsync(value);
      closeSheet();
      showToast(t('saved', lang));
    } catch (e) {
      log.warn('share: income save failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    }
  }
  useSheetSticky(<Button label={t('save', lang)} variant="primary" disabled={!demo && (value == null || save.isPending)} onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{t('your-income-for-splitting', lang)}</Txt>
      {setup && <FieldShell label={t('your-income-for-splitting', lang)}>
        <AmountInput label={t('your-income-for-splitting', lang)} valueCents={mine} onChange={(c) => setIncome(c ?? undefined)} />
        <Txt style="small" color={color['ink-2']} textStyle={{ marginTop: 6, marginHorizontal: 4 }}>{t('per-month-you-enter-only-your-own-income-each-me', lang)}</Txt>
      </FieldShell>}
    </>
  );
}

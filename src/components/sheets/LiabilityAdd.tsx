import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { dayOrdinal } from '@/i18n/compose';
import { useAddLiability } from '@/hooks/useLiabilityWrites';
import { log } from '@/lib/log';
import { parseDayOfMonth } from '@/lib/parseDay';

// prototype/parts/5b-extra-sheets.html Sheet/LiabilityAdd: a provider Kompas has not seen yet, added by hand. Only the name is needed;
// without a balance it shows "balance unknown · Edit" until a purchase or a bank payment tells more. Demo mode only closes and toasts.
export function LiabilityAdd() {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  const add = useAddLiability();
  const [name, setName] = useState('');
  const [balanceCents, setBalanceCents] = useState<number | null>(null);
  const [instalmentCents, setInstalmentCents] = useState<number | null>(null);
  const [day, setDay] = useState('');
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);

  async function onSave() {
    if (demo) { closeSheet(); return toast(t('saved', lang)); }
    if (!name.trim()) return setError(t('enter-a-provider', lang));
    if (saving.current) return;
    saving.current = true;
    try {
      await add.mutateAsync({ label: name.trim(), balanceCents, instalmentCents, dueDay: parseDayOfMonth(day) });
      closeSheet();
      toast(t('saved', lang));
    } catch (e) {
      log.error('liability.add failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    } finally {
      saving.current = false;
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{t('add-provider', lang)}</Txt>
      <TextField label={t('provider', lang)} value={name} onChangeText={(v) => { setName(v); setError(null); }} placeholder={t('e-g-riverty', lang)} testID="liability-add-name" />
      {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('outstanding-balance', lang)}</Txt>
        <AmountInput valueCents={balanceCents} onChange={setBalanceCents} />
      </View>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('instalment', lang)}</Txt>
        <AmountInput valueCents={instalmentCents} onChange={setInstalmentCents} />
      </View>
      <TextField label={t('day-of-the-month', lang)} value={day} onChangeText={setDay} placeholder={dayOrdinal(5, lang)} />
    </>
  );
}

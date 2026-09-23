import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Segmented } from '../Segmented';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { savingsAccount } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/5b-extra-sheets.html:55-66 Sheet/GoalEdit. Demo mode: no props (Cash/Wish/Check's own
// zero-prop precedent).
export function GoalEdit() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  // Outside demo the sheet opens empty and offers no demo savings account (NL•• 5678).
  const demo = useSession((s) => s.demo);
  const [targetCents, setTargetCents] = useState<number | null>(demo ? 300000 : null);
  const [perMonthCents, setPerMonthCents] = useState<number | null>(demo ? 25000 : null);
  const [targetDate, setTargetDate] = useState(demo ? t('juni-2027', lang) : '');
  const [balance, setBalance] = useState(0);

  useSheetSticky(<Button label={t('opslaan', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('opgeslagen', lang)); }} />);

  return (
    <>
      <Txt style="title">{t('buffer', lang)}</Txt>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('doel', lang)}</Txt>
        <AmountInput valueCents={targetCents} onChange={setTargetCents} />
      </View>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('per-maand', lang)}</Txt>
        <AmountInput valueCents={perMonthCents} onChange={setPerMonthCents} />
      </View>
      <TextField label={t('streefdatum-optioneel', lang)} value={targetDate} onChangeText={setTargetDate} />
      {demo && (
        <FieldShell label={t('saldo', lang)}>
          <Segmented options={[savingsAccount('NL•• 5678', lang), t('handmatig', lang)]} value={balance} onChange={setBalance} />
        </FieldShell>
      )}
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
        {t('kompas-controleert-na-elke-salarisdag-of-de-over', lang)}
      </Txt>
    </>
  );
}

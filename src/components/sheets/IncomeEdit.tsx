import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Segmented } from '../Segmented';
import { Switch } from '../Switch';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useToday } from '@/hooks/useToday';
import { t } from '@/i18n';
import { dayOrdinal } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/5-sheets.html:53-63 Sheet/IncomeEdit. Demo mode: Confirm only closes the sheet and
// toasts (no persistence yet). Name/day default to the detected demo income; the amount comes from
// useToday()'s own total (€ 3.300, ruling A — not the brief's stale € 2.450).
export function IncomeEdit() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const { data: model } = useToday();
  // Outside demo nothing is prefilled from the demo income: the amount and day come from the real
  // data when there is any, the name and the "gevonden" line are the demo's own.
  const demo = useSession((s) => s.demo);
  const [name, setName] = useState(demo ? t('salaris-werkgever-b-v', lang) : '');
  const [amountCents, setAmountCents] = useState<number | null>(model?.explain?.incomeCents || (demo ? 330000 : null)); // 0 = no income seen: no € 0,00 prefill (review M7)
  const [frequency, setFrequency] = useState(0);
  const payday = model?.payday ?? (demo ? 24 : null);
  const [day, setDay] = useState(payday != null ? dayOrdinal(payday, lang) : '');
  const [mainIncome, setMainIncome] = useState(true);

  useSheetSticky(<Button label={t('bevestigen', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('bevestigd', lang)); }} />);

  return (
    <>
      <Txt style="title">{t('inkomen', lang)}</Txt>
      {demo && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('gevonden-6-laatste-24-aug', lang)}</Txt>}
      <TextField label={t('naam', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('bedrag', lang)}</Txt>
        <AmountInput valueCents={amountCents} onChange={setAmountCents} />
      </View>
      <FieldShell label={t('frequentie', lang)}>
        <Segmented options={[t('maandelijks', lang), t('per-4-weken', lang), t('jaarlijks', lang)]} value={frequency} onChange={setFrequency} />
      </FieldShell>
      <TextField label={t('dag', lang)} value={day} onChangeText={setDay} />
      {/* prototype/parts/5-sheets.html:58 `.toggle` is a plain sibling of the `.field` rows above it —
          no margin-top of its own (only `.field{margin-top:16px}` applies, and `.toggle` isn't a
          `.field`) — so this needs no extra wrapper margin the way TextField/AmountInput's Field does. */}
      <Switch value={mainIncome} onChange={setMainIncome} label={t('dit-is-mijn-hoofdinkomen', lang)} sub={t('bepaalt-de-salarisdag', lang)} />
    </>
  );
}

import { useState } from 'react';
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

// prototype/parts/5b-extra-sheets.html:68-79 Sheet/LiabilityEdit. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent) — "Klarna" has no i18n id (a brand name, same hardcoded-literal precedent as
// TransactionRow.tsx's `<Chip label="Klarna" .../>`), reported as a missing-string concern.
export function LiabilityEdit() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const [outstandingCents, setOutstandingCents] = useState<number | null>(41200);
  const [instalmentCents, setInstalmentCents] = useState<number | null>(10300);
  const [day, setDay] = useState(dayOrdinal(5, lang));

  useSheetSticky(<Button label={t('opslaan', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('opgeslagen', lang)); }} />);

  return (
    <>
      <Txt style="title">Klarna</Txt>{/* eslint-disable-line design -- brand name, no i18n id (see file header) */}
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>
        {t('eerste-betaling-gezien-op-5-aug-wat-staat-er-nog', lang)}
      </Txt>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('openstaand-saldo', lang)}</Txt>
        <AmountInput valueCents={outstandingCents} onChange={setOutstandingCents} />
      </View>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('termijn', lang)}</Txt>
        <AmountInput valueCents={instalmentCents} onChange={setInstalmentCents} />
      </View>
      <TextField label={t('dag-van-de-maand', lang)} value={day} onChangeText={setDay} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 8 }}>
        <Txt>{t('bronnen', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{t('bank-e-mail', lang)}</Txt>
      </View>
    </>
  );
}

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
import { useActionToast } from '@/hooks/useActionToast';
import { useSetBalance } from '@/hooks/useLiabilityWrites';
import { formatDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { tr } from '@/i18n';

// prototype/parts/5b-extra-sheets.html:68-79 Sheet/LiabilityEdit. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent). "Klarna" is the brand-name id `klarna` (same text in every language).
// Outside demo (Phase 4) it edits one liability (PlanLiabilities passes it): what is still owed, the
// instalment and its day are stored, and the "vul het saldo in" question is answered.
export function LiabilityEdit({ liabilityId, label, currentBalanceCents, instalmentCents: storedInstalment, dueDay, firstPaymentDate }: {
  liabilityId?: number;
  label?: string;
  currentBalanceCents?: number;
  instalmentCents?: number | null;
  dueDay?: number | null;
  firstPaymentDate?: string | null;
} = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, showToast: toast } = useOverlay();
  // Demo (and the bare sheet): the prototype's toast; a real liability is saved first.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const real = !demo && liabilityId != null;
  const save = useSetBalance();
  const [outstandingCents, setOutstandingCents] = useState<number | null>(demo ? 41200 : real ? currentBalanceCents ?? null : null);
  const [instalmentCents, setInstalmentCents] = useState<number | null>(demo ? 10300 : real ? storedInstalment ?? null : null);
  const [day, setDay] = useState(demo ? dayOrdinal(5, lang) : real && dueDay != null ? dayOrdinal(dueDay, lang) : '');

  async function onSave() {
    closeSheet();
    if (!real) return showToast(t('opgeslagen', lang));
    const d = parseInt(day, 10);
    try {
      await save.mutateAsync({ liabilityId: liabilityId!, cents: outstandingCents ?? 0, instalmentCents, dueDay: d >= 1 && d <= 31 ? d : null });
      toast(t('opgeslagen', lang));
    } catch (e) {
      log.error('liability.save failed', String(e));
      toast(t('opslaan-mislukt-probeer-het-opnieuw', lang));
    }
  }

  useSheetSticky(<Button label={t('opslaan', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{demo ? t('klarna', lang) : real ? tr(label ?? '', lang) : t('openstaand', lang)}</Txt>
      {(demo || (real && firstPaymentDate)) && (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>
          {demo ? t('eerste-betaling-gezien-op-5-aug-wat-staat-er-nog', lang) : tr(`Eerste betaling gezien op ${formatDay(firstPaymentDate!, 'nl')}. Wat staat er nog open?`, lang)}
        </Txt>
      )}
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('openstaand-saldo', lang)}</Txt>
        <AmountInput valueCents={outstandingCents} onChange={setOutstandingCents} />
      </View>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('termijn', lang)}</Txt>
        <AmountInput valueCents={instalmentCents} onChange={setInstalmentCents} />
      </View>
      <TextField label={t('dag-van-de-maand', lang)} value={day} onChangeText={setDay} />
      {demo && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 8 }}>
          <Txt>{t('bronnen', lang)}</Txt>
          <Txt style="meta" color={color['ink-2']}>{t('bank-e-mail', lang)}</Txt>
        </View>
      )}
    </>
  );
}

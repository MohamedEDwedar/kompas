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
import { t, trStored } from '@/i18n';
import { dayOrdinal } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';
import { useSetBalance } from '@/hooks/useLiabilityWrites';
import { formatDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { parseDayOfMonth } from '@/lib/parseDay';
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
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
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
    if (!real) return showToast(t('saved', lang));
    const d = parseDayOfMonth(day); // any digits ("5", "٥", "the 5th"): src/lib/parseDay.ts
    try {
      await save.mutateAsync({ liabilityId: liabilityId!, cents: outstandingCents ?? 0, instalmentCents, dueDay: d });
      toast(t('saved', lang));
    } catch (e) {
      log.error('liability.save failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{demo ? t('klarna', lang) : real ? trStored(label ?? '', lang) : t('outstanding', lang)}</Txt>
      {(demo || (real && firstPaymentDate)) && (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>
          {demo ? t('first-payment-seen-on-5-aug-what-is-still-outsta', lang) : tr(`First payment seen on ${formatDay(firstPaymentDate!, 'en')}. What is still outstanding?`, lang)}
        </Txt>
      )}
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('outstanding-balance', lang)}</Txt>
        <AmountInput valueCents={outstandingCents} onChange={setOutstandingCents} />
      </View>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('instalment', lang)}</Txt>
        <AmountInput valueCents={instalmentCents} onChange={setInstalmentCents} />
      </View>
      <TextField label={t('day-of-the-month', lang)} value={day} onChangeText={setDay} />
      {demo && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 8 }}>
          <Txt>{t('sources', lang)}</Txt>
          <Txt style="meta" color={color['ink-2']}>{t('bank-e-mail', lang)}</Txt>
        </View>
      )}
    </>
  );
}

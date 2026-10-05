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
import { balanceWorkedOut, dayOrdinal } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';
import { useClearBalance, useDeleteLiability, useSetBalance } from '@/hooks/useLiabilityWrites';
import { log } from '@/lib/log';
import { parseDayOfMonth } from '@/lib/parseDay';

// prototype/parts/5b-extra-sheets.html:68-79 Sheet/LiabilityEdit. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent). the pay-later brand name is an i18n id (same text in every language).
// Outside demo it edits one liability (PlanLiabilities and Today pass it): what is still owed (typing it makes it the owner's, which wins
// until "Use the calculated balance"; left empty on an unknown balance it stays unknown), the instalment and its day. Delete provider is
// remembered (Kompas never adds it again) and asks first.
export function LiabilityEdit({ liabilityId, label, balanceSource, currentBalanceCents, instalmentCents: storedInstalment, dueDay }: {
  liabilityId?: number;
  label?: string;
  balanceSource?: 'derived' | 'owner' | 'unknown';
  currentBalanceCents?: number;
  instalmentCents?: number | null;
  dueDay?: number | null;
  firstPaymentDate?: string | null; // still sent by the screens; the sheet no longer asks a question about it
} = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const toast = useOverlay((s) => s.showToast);
  // Demo (and the bare sheet): the prototype's toast; a real liability is saved first.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const real = !demo && liabilityId != null;
  const save = useSetBalance();
  const clear = useClearBalance();
  const remove = useDeleteLiability();
  // An unknown balance starts empty: only a typed one is saved.
  const [outstandingCents, setOutstandingCents] = useState<number | null>(demo ? 41200 : real && balanceSource !== 'unknown' ? currentBalanceCents ?? null : null);
  const [instalmentCents, setInstalmentCents] = useState<number | null>(demo ? 10300 : real ? storedInstalment ?? null : null);
  const [day, setDay] = useState(demo ? dayOrdinal(5, lang) : real && dueDay != null ? dayOrdinal(dueDay, lang) : '');

  async function onSave() {
    closeSheet();
    if (!real) return showToast(t('saved', lang));
    const d = parseDayOfMonth(day); // any digits ("5", "٥", "the 5th"): src/lib/parseDay.ts
    try {
      await save.mutateAsync({ liabilityId: liabilityId!, cents: outstandingCents, instalmentCents, dueDay: d });
      toast(t('saved', lang));
    } catch (e) {
      log.error('liability.save failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  async function onUseCalculated() {
    if (!real) return toast(t('using-the-calculated-balance', lang));
    closeSheet();
    try {
      await clear.mutateAsync(liabilityId!);
      toast(t('using-the-calculated-balance', lang));
    } catch (e) {
      log.error('liability.clear failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }
  // Delete asks first; the safe choice (Cancel) has the focus. The demo only closes and toasts.
  function onDelete() {
    openDialog('delete-liability', {
      title: t('delete-this-provider', lang),
      body: t('its-purchases-are-removed-with-it-kompas-will-no', lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        { label: t('delete', lang), variant: 'danger', onPress: async () => {
          closeDialog();
          closeSheet();
          if (real) {
            try { await remove.mutateAsync(liabilityId!); } catch (e) { log.error('liability.delete failed', String(e)); return toast(t('couldn-t-save-try-again', lang)); }
          }
          toast(t('provider-deleted', lang));
        } },
      ],
    });
  }

  useSheetSticky(
    // The prototype's `.btn-row`: every button takes an equal share of the row.
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
      <View style={{ flex: 1 }}><Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} /></View>
      {(demo || balanceSource === 'owner') && <View style={{ flex: 1 }}><Button label={t('use-the-calculated-balance', lang)} variant="text" style={{ alignSelf: 'stretch' }} onPress={() => { void onUseCalculated(); }} /></View>}
      {(demo || real) && <View style={{ flex: 1 }}><Button label={t('delete-provider', lang)} variant="text" color={color.over} style={{ alignSelf: 'stretch' }} onPress={onDelete} /></View>}
    </View>,
  );

  return (
    <>
      <Txt style="title">{t('edit-balance', lang)}</Txt>
      {(demo || real) && (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>
          {demo ? t('klarna-kompas-works-the-balance-out-from-the-pur', lang) : balanceWorkedOut(label ?? '', lang)}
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

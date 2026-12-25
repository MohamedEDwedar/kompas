import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Segmented } from '../Segmented';
import { Switch } from '../Switch';
import { AmountInput } from '../AmountInput';
import { Chip } from '../Chip';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useToday } from '@/hooks/useToday';
import { t, tr } from '@/i18n';
import { MONTH_ABBR } from '@/lib/dates';
import { dayOrdinal } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';
import { useDeleteIncome, useSaveIncome } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';
import { parseDayOfMonth } from '@/lib/parseDay';

// The row the sheet edits (Plan → Inkomen); absent for a new source.

export interface IncomeEditRow { id: number; label: string; amountCents: number; cadence: 'monthly' | 'fourweekly' | 'yearly' | 'once'; anchorDate?: string | null; dayOfMonth: number | null; month: number | null; isPrimary: boolean }
// Segmented order: Maandelijks, Per 4 weken, Jaarlijks. A once-off income has no segment: it reopens with none
// ticked (FREQ_ONCE) and is saved as it was until the owner picks one.
const CADENCE_OF = ['monthly', 'fourweekly', 'yearly'] as const;
const FREQ_ONCE = -1;
const FREQ_OF = { monthly: 0, fourweekly: 1, yearly: 2, once: FREQ_ONCE } as const;
// A yearly income's month (holiday allowance in May): twelve chips, the English month abbreviations (§5.11, §12 item 17).

// prototype/parts/5-sheets.html:53-63 Sheet/IncomeEdit. Demo mode: Confirm only closes the sheet and
// toasts. Name/day default to the detected demo income; the amount comes from useToday()'s own total
// (€ 3.300, ruling A — not the brief's stale € 2.450). Outside demo (Phase 2) it saves the source, and the
// main-income switch sets the payday.
export function IncomeEdit({ edit }: { edit?: IncomeEditRow } = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const save = useSaveIncome();
  const remove = useDeleteIncome();
  const { data: model } = useToday();
  // Outside demo nothing is prefilled from the demo income: the amount and day come from the real
  // data when there is any, the name and the "gevonden" line are the demo's own.
  const demo = useSession((s) => s.demo);
  // The demo name is the frame's value: a company name, the same in every language.
  const [name, setName] = useState(edit ? edit.label : demo ? 'Employer B.V.' : '');
  const [amountCents, setAmountCents] = useState<number | null>(edit ? edit.amountCents : model?.explain?.incomeCents || (demo ? 330000 : null)); // 0 = no income seen: no € 0,00 prefill (review M7)
  const [frequency, setFrequency] = useState<number>(edit ? FREQ_OF[edit.cadence] : 0);
  // 1–12. A new income starts on May, as the prototype shows; one in the plan without a month opens with none chosen, so Save cannot store a month nobody
  // knows (Clarity C6, Screen sh-income-nomonth).
  const [month, setMonth] = useState<number | null>(edit ? edit.month : 5);
  const payday = edit ? edit.dayOfMonth : model?.payday ?? (demo ? 24 : null);
  const [day, setDay] = useState(payday != null ? dayOrdinal(payday, lang) : '');
  // Main by default only for the current main income, or a first income (no payday yet): a second
  // source added later never moves the payday unless switched on.
  const [mainIncome, setMainIncome] = useState(edit ? edit.isPrimary : demo || model?.payday == null);
  const [error, setError] = useState<string | null>(null);
  const [dayError, setDayError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);

  async function onSave() {
    if (busy) return;
    if (demo) { closeSheet(); return showToast(t('saved', lang)); }
    if (amountCents == null || amountCents <= 0) return setError(t('enter-an-amount', lang));
    const d = parseDayOfMonth(day);
    // The main income's day is the payday: without one Kompas cannot start the period (owner report 27 Sep).
    if (mainIncome && frequency !== 2 && d == null) return setDayError(t('enter-the-day-your-income-arrives-1-31', lang));
    const cadence = frequency === FREQ_ONCE ? edit!.cadence : CADENCE_OF[frequency];
    const input = { ...(edit && { id: edit.id }), label: name.trim() || t('income', 'en'), amountCents, cadence, dayOfMonth: d, month: frequency === 2 ? month : null, makePrimary: mainIncome };
    setBusy(true);
    try {
      await save.mutateAsync(input);
      closeSheet();
      toast(t('saved', lang));
    } catch (e) {
      // The sheet stays open with what was typed (U11).
      log.error('plan.income save failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    } finally {
      setBusy(false);
    }
  }

  // Delete asks first ("Delete this income?", Cancel has the focus); the demo only closes and toasts.
  function onDelete() {
    openDialog('delete-income', {
      title: t('delete-this-income', lang),
      body: t('it-is-removed-from-your-plan-and-kompas-will-not', lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        {
          label: t('delete', lang), variant: 'danger',
          onPress: async () => {
            closeDialog();
            if (demo) { closeSheet(); return showToast(t('income-deleted', lang)); }
            try {
              await remove.mutateAsync(edit!.id);
              closeSheet();
              toast(t('income-deleted', lang));
            } catch (e) {
              log.error('plan.income delete failed', String(e));
              toast(t('couldn-t-save-try-again', lang));
            }
          },
        },
      ],
    });
  }

  useSheetSticky(
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16, alignItems: 'center' }}>
      <View style={{ flex: 1 }}><Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} /></View>
      {(demo || edit) && <View style={{ flex: 1 }}><Button label={t('delete', lang)} variant="text" color={color.over} style={{ alignSelf: 'stretch' }} onPress={onDelete} /></View>}
    </View>,
  );

  return (
    <>
      <Txt style="title">{t('income', lang)}</Txt>
      {demo && !edit && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('found-6-last-24-aug', lang)}</Txt>}
      <TextField label={t('name', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('amount', lang)}</Txt>
        <AmountInput testID="income-amount" valueCents={amountCents} onChange={(c) => { setAmountCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
      <FieldShell label={t('frequency', lang)}>
        <Segmented options={[t('monthly', lang), t('every-4-weeks', lang), t('yearly', lang)]} value={frequency} onChange={setFrequency} />
      </FieldShell>
      {frequency === 2 && (
        <FieldShell label={t('month', lang)}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {MONTH_ABBR.map((m, i) => <Chip key={m} variant="filter" label={tr(m, lang)} pressed={month === i + 1} onPress={() => setMonth(i + 1)} />)}
          </View>
        </FieldShell>
      )}
      <TextField label={t('day', lang)} value={day} onChangeText={(v) => { setDay(v); setDayError(null); }} />
      {dayError ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{dayError}</Txt> : null}
      {/* prototype/parts/5-sheets.html:58 `.toggle` is a plain sibling of the `.field` rows above it —
          no margin-top of its own (only `.field{margin-top:16px}` applies, and `.toggle` isn't a
          `.field`) — so this needs no extra wrapper margin the way TextField/AmountInput's Field does. */}
      <Switch value={mainIncome} onChange={setMainIncome} label={t('this-is-my-regular-income', lang)} sub={t('sets-the-payday', lang)} />
    </>
  );
}

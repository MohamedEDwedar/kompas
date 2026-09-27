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
import { dayOrdinal } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';
import { useSaveIncome } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';

// The row the sheet edits (Plan → Inkomen); absent for a new source.
// "25", "de 25e", "the 25th", Arabic-Indic "٢٥" or Persian "۲۵" → 25; nothing readable → null.
export function parseDayOfMonth(text: string): number | null {
  const western = text.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
  const d = Number(/\d{1,2}/.exec(western)?.[0]);
  return d >= 1 && d <= 31 ? d : null;
}

export interface IncomeEditRow { id: number; label: string; amountCents: number; cadence: 'monthly' | 'yearly' | 'once'; dayOfMonth: number | null; month: number | null; isPrimary: boolean }
// Segmented order: Maandelijks, Per 4 weken, Jaarlijks. income_sources has no four-weekly cadence, so
// "per 4 weken" is stored as monthly (a four-weekly salary lands on a different day each month anyway).
const CADENCE_OF = ['monthly', 'monthly', 'yearly'] as const;
// A yearly income's month (vakantiegeld in mei): twelve chips, the Dutch source names (§5.11, §12 item 17).
const MONTHS_NL = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'] as const;

// prototype/parts/5-sheets.html:53-63 Sheet/IncomeEdit. Demo mode: Confirm only closes the sheet and
// toasts. Name/day default to the detected demo income; the amount comes from useToday()'s own total
// (€ 3.300, ruling A — not the brief's stale € 2.450). Outside demo (Phase 2) it saves the source, and the
// main-income switch sets the payday.
export function IncomeEdit({ edit }: { edit?: IncomeEditRow } = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, showToast: toast } = useOverlay();
  const showToast = useActionToast();
  const save = useSaveIncome();
  const { data: model } = useToday();
  // Outside demo nothing is prefilled from the demo income: the amount and day come from the real
  // data when there is any, the name and the "gevonden" line are the demo's own.
  const demo = useSession((s) => s.demo);
  const [name, setName] = useState(edit ? edit.label : demo ? t('salaris-werkgever-b-v', lang) : '');
  const [amountCents, setAmountCents] = useState<number | null>(edit ? edit.amountCents : model?.explain?.incomeCents || (demo ? 330000 : null)); // 0 = no income seen: no € 0,00 prefill (review M7)
  const [frequency, setFrequency] = useState(edit?.cadence === 'yearly' ? 2 : 0);
  const [month, setMonth] = useState(edit?.month ?? 5); // 1–12; mei, as the prototype shows
  const payday = edit ? edit.dayOfMonth : model?.payday ?? (demo ? 24 : null);
  const [day, setDay] = useState(payday != null ? dayOrdinal(payday, lang) : '');
  // Main by default only for the current main income, or a first income (no payday yet): a second
  // source added later never moves the payday unless switched on.
  const [mainIncome, setMainIncome] = useState(edit ? edit.isPrimary : demo || model?.payday == null);
  const [error, setError] = useState<string | null>(null);
  const [dayError, setDayError] = useState<string | null>(null);

  async function confirm() {
    if (demo) { closeSheet(); return showToast(t('bevestigd', lang)); }
    if (amountCents == null || amountCents <= 0) return setError(t('vul-een-bedrag-in', lang));
    const d = parseDayOfMonth(day);
    // The main income's day is the payday: without one Kompas cannot start the period (owner report 27 Sep).
    if (mainIncome && CADENCE_OF[frequency] === 'monthly' && d == null) return setDayError(t('vul-de-dag-in-waarop-je-salaris-binnenkomt-1-31', lang));
    const input = { ...(edit && { id: edit.id }), label: name.trim() || t('inkomen', 'nl'), amountCents, cadence: CADENCE_OF[frequency], dayOfMonth: d, month: frequency === 2 ? month : null, makePrimary: mainIncome };
    closeSheet();
    try {
      await save.mutateAsync(input);
      toast(t('opgeslagen', lang));
    } catch (e) {
      log.error('plan.income save failed', String(e));
      toast(t('opslaan-mislukt-probeer-het-opnieuw', lang));
    }
  }

  useSheetSticky(<Button label={t('bevestigen', lang)} variant="primary" onPress={() => { void confirm(); }} />);

  return (
    <>
      <Txt style="title">{t('inkomen', lang)}</Txt>
      {demo && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('gevonden-6-laatste-24-aug', lang)}</Txt>}
      <TextField label={t('naam', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('bedrag', lang)}</Txt>
        <AmountInput testID="income-amount" valueCents={amountCents} onChange={(c) => { setAmountCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
      <FieldShell label={t('frequentie', lang)}>
        <Segmented options={[t('maandelijks', lang), t('per-4-weken', lang), t('jaarlijks', lang)]} value={frequency} onChange={setFrequency} />
      </FieldShell>
      {frequency === 2 && (
        <FieldShell label={t('maand', lang)}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {MONTHS_NL.map((m, i) => <Chip key={m} variant="filter" label={tr(m, lang)} pressed={month === i + 1} onPress={() => setMonth(i + 1)} />)}
          </View>
        </FieldShell>
      )}
      <TextField label={t('dag', lang)} value={day} onChangeText={(v) => { setDay(v); setDayError(null); }} />
      {dayError ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{dayError}</Txt> : null}
      {/* prototype/parts/5-sheets.html:58 `.toggle` is a plain sibling of the `.field` rows above it —
          no margin-top of its own (only `.field{margin-top:16px}` applies, and `.toggle` isn't a
          `.field`) — so this needs no extra wrapper margin the way TextField/AmountInput's Field does. */}
      <Switch value={mainIncome} onChange={setMainIncome} label={t('dit-is-mijn-hoofdinkomen', lang)} sub={t('bepaalt-de-salarisdag', lang)} />
    </>
  );
}

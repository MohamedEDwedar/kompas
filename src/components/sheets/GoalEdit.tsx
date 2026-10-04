import { useState, useRef } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Segmented } from '../Segmented';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { monthName } from '@/lib/dates';
import { sourceNotation, toDigits } from '@/lib/format';
import { currentDigits } from '@/lib/money';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { savingsAccount } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';
import { useSaveGoal } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';

// The goal the sheet edits (Plan → Spaardoelen); absent for a new one.
export interface GoalEditRow { id: number; label: string; targetCents: number; monthlyContributionCents: number; deadline: string | null; manualBalanceCents: number | null }

// "June 2027", "juni 2027", "يونيو ٢٠٢٧", "jun 2027", "6-2027" or "2027-06" → '2027-06-01'; anything else → null. A month
// name reads in any of the three languages (the field starts in the app's language, the owner may type another).
const MONTH_PREFIX: Record<string, number> = { jan: 1, feb: 2, maa: 3, mrt: 3, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12 };
const MONTH_NAME = new Map<string, number>();
for (let m = 1; m <= 12; m++) for (const l of ['en', 'nl', 'ar'] as const) MONTH_NAME.set(monthName(m, l).toLowerCase(), m);
export function parseDeadline(text: string): string | null {
  const s = sourceNotation(text).trim().toLowerCase();
  let m: number | undefined;
  let y: number | undefined;
  const named = /^(\S+?)\.?\s+(\d{4})$/.exec(s);
  const numeric = /^(\d{1,2})[-/ ](\d{4})$/.exec(s);
  const iso = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(s);
  if (named) { m = MONTH_NAME.get(named[1]) ?? MONTH_PREFIX[named[1].slice(0, 3)]; y = Number(named[2]); }
  else if (numeric) { m = Number(numeric[1]); y = Number(numeric[2]); }
  else if (iso) { y = Number(iso[1]); m = Number(iso[2]); }
  return m && m >= 1 && m <= 12 && y ? `${y}-${String(m).padStart(2, '0')}-01` : null;
}
// The field's text for a stored deadline: the month's name and the year in the language ("June 2027", "juni 2027",
// "يونيو ٢٠٢٧").
export const deadlineText = (iso: string | null, lang: Lang) => (iso ? `${monthName(Number(iso.slice(5, 7)), lang)} ${toDigits(iso.slice(0, 4), currentDigits(lang))}` : '');

// prototype/parts/5b-extra-sheets.html:55-66 Sheet/GoalEdit. Demo mode: no props (Cash/Wish/Check's own
// zero-prop precedent). Outside demo (Phase 2) it saves target, monthly amount and deadline; the balance
// stays as stored (manual unless a savings account is linked).
export function GoalEdit({ edit }: { edit?: GoalEditRow } = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const save = useSaveGoal();
  // Outside demo the sheet opens empty and offers no demo savings account (NL•• 5678).
  const demo = useSession((s) => s.demo);
  const [targetCents, setTargetCents] = useState<number | null>(edit ? edit.targetCents : demo ? 300000 : null);
  const [perMonthCents, setPerMonthCents] = useState<number | null>(edit ? edit.monthlyContributionCents : demo ? 25000 : null);
  const [targetDate, setTargetDate] = useState(edit ? deadlineText(edit.deadline, lang) : demo ? t('june-2027', lang) : '');
  const [balance, setBalance] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const saving = useRef(false); // a second tap while the first save runs does nothing (the sheet stays open until it is stored)
  async function saveGoal() {
    if (demo) { closeSheet(); return showToast(t('saved', lang)); }
    if (targetCents == null || targetCents <= 0) return setError(t('enter-an-amount', lang));
    const input = { ...(edit && { id: edit.id }), label: edit?.label ?? t('buffer', 'en'), targetCents, monthlyContributionCents: perMonthCents ?? 0, deadline: parseDeadline(targetDate), manualBalanceCents: edit?.manualBalanceCents ?? null };
    if (saving.current) return;
    saving.current = true;
    try {
      await save.mutateAsync(input);
      closeSheet();
      toast(t('saved', lang));
    } catch (e) {
      log.error('plan.goal save failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    } finally {
      saving.current = false;
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void saveGoal(); }} />);

  return (
    <>
      <Txt style="title">{t('buffer', lang)}</Txt>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('target', lang)}</Txt>
        <AmountInput valueCents={targetCents} onChange={(c) => { setTargetCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('per-month', lang)}</Txt>
        <AmountInput valueCents={perMonthCents} onChange={setPerMonthCents} />
      </View>
      <TextField testID="goal-deadline-input" label={t('target-date-optional', lang)} value={targetDate} onChangeText={setTargetDate} />
      {demo && (
        <FieldShell label={t('balance', lang)}>
          <Segmented options={[savingsAccount('NL•• 5678', lang), t('manual', lang)]} value={balance} onChange={setBalance} />
        </FieldShell>
      )}
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
        {t('kompas-checks-after-every-payday-whether-the-tra', lang)}
      </Txt>
    </>
  );
}

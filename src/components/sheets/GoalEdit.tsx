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
import { useSaveGoal } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';

// The goal the sheet edits (Plan → Spaardoelen); absent for a new one.
export interface GoalEditRow { id: number; label: string; targetCents: number; monthlyContributionCents: number; deadline: string | null; manualBalanceCents: number | null }

// "juni 2027", "jun 2027", "june 2027", "6-2027" or "2027-06" → '2027-06-01'; anything else → null.
const MONTH_PREFIX: Record<string, number> = { jan: 1, feb: 2, maa: 3, mrt: 3, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12 };
const FULL_NL = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
export function parseDeadline(text: string): string | null {
  const s = text.trim().toLowerCase();
  let m: number | undefined;
  let y: number | undefined;
  const named = /^([a-z]+)\.?\s+(\d{4})$/.exec(s);
  const numeric = /^(\d{1,2})[-/ ](\d{4})$/.exec(s);
  const iso = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(s);
  if (named) { m = MONTH_PREFIX[named[1].slice(0, 3)]; y = Number(named[2]); }
  else if (numeric) { m = Number(numeric[1]); y = Number(numeric[2]); }
  else if (iso) { y = Number(iso[1]); m = Number(iso[2]); }
  return m && m >= 1 && m <= 12 && y ? `${y}-${String(m).padStart(2, '0')}-01` : null;
}
const deadlineText = (iso: string | null) => (iso ? `${FULL_NL[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : '');

// prototype/parts/5b-extra-sheets.html:55-66 Sheet/GoalEdit. Demo mode: no props (Cash/Wish/Check's own
// zero-prop precedent). Outside demo (Phase 2) it saves target, monthly amount and deadline; the balance
// stays as stored (manual until Phase 5 links the savings account).
export function GoalEdit({ edit }: { edit?: GoalEditRow } = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, showToast: toast } = useOverlay();
  const showToast = useActionToast();
  const save = useSaveGoal();
  // Outside demo the sheet opens empty and offers no demo savings account (NL•• 5678).
  const demo = useSession((s) => s.demo);
  const [targetCents, setTargetCents] = useState<number | null>(edit ? edit.targetCents : demo ? 300000 : null);
  const [perMonthCents, setPerMonthCents] = useState<number | null>(edit ? edit.monthlyContributionCents : demo ? 25000 : null);
  const [targetDate, setTargetDate] = useState(edit ? deadlineText(edit.deadline) : demo ? t('juni-2027', lang) : '');
  const [balance, setBalance] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function saveGoal() {
    if (demo) { closeSheet(); return showToast(t('opgeslagen', lang)); }
    if (targetCents == null || targetCents <= 0) return setError(t('vul-een-bedrag-in', lang));
    const input = { ...(edit && { id: edit.id }), label: edit?.label ?? t('buffer', 'nl'), targetCents, monthlyContributionCents: perMonthCents ?? 0, deadline: parseDeadline(targetDate), manualBalanceCents: edit?.manualBalanceCents ?? null };
    closeSheet();
    try {
      await save.mutateAsync(input);
      toast(t('opgeslagen', lang));
    } catch (e) {
      log.error('plan.goal save failed', String(e));
      toast(t('opslaan-mislukt-probeer-het-opnieuw', lang));
    }
  }

  useSheetSticky(<Button label={t('opslaan', lang)} variant="primary" onPress={() => { void saveGoal(); }} />);

  return (
    <>
      <Txt style="title">{t('buffer', lang)}</Txt>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('doel', lang)}</Txt>
        <AmountInput valueCents={targetCents} onChange={(c) => { setTargetCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('per-maand', lang)}</Txt>
        <AmountInput valueCents={perMonthCents} onChange={setPerMonthCents} />
      </View>
      <TextField testID="goal-deadline-input" label={t('streefdatum-optioneel', lang)} value={targetDate} onChangeText={setTargetDate} />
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

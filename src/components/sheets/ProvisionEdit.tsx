import { useState, useRef } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Segmented } from '../Segmented';
import { Card } from '../Card';
import { KvRow } from '../KvRow';
import { MoneyText } from '../MoneyText';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t, trStored } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';
import { useSaveProvision } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';
import { getClock } from '@/lib/clock';
import { nextFirstOfMonth } from '@/lib/dateMath';

// The potje the sheet edits (Plan → Potjes & kalender); absent for a new one.
export interface ProvisionEditRow { id: number; label: string; annualAmountCents: number; nextDue: string | null; kind?: (typeof KIND_VALUES)[number] }

const MONTH_OPTIONS = ['april', 'october', 'other-2'] as const;
const KIND_OPTIONS = ['cost', 'income', 'admin'] as const;
// The stored Soort (provisions.kind) in segment order.
const KIND_VALUES = ['kosten', 'inkomen', 'admin'] as const; // not a category key

// prototype/parts/5b-extra-sheets.html:42-53 Sheet/ProvisionEdit. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent) — the "Per maand opzij" card recomputes live from the yearly amount, same as
// the prototype's provCalc(this). Outside demo (Phase 2) it saves the potje; the month segment moves its
// next due date (april / oktober), "anders" keeps the one it has.
export function ProvisionEdit({ edit }: { edit?: ProvisionEditRow } = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const save = useSaveProvision();
  // Outside demo the sheet opens empty rather than on the demo's "APK + onderhoud € 400".
  const demo = useSession((s) => s.demo);
  const [name, setName] = useState(edit ? trStored(edit.label, lang) : demo ? t('mot-maintenance', lang) : '');
  const [yearlyCents, setYearlyCents] = useState<number | null>(edit ? edit.annualAmountCents : demo ? 40000 : null);
  const dueMonth = edit?.nextDue ? Number(edit.nextDue.slice(5, 7)) : null;
  const [month, setMonth] = useState(edit ? (dueMonth === 4 ? 0 : dueMonth === 10 ? 1 : 2) : 0);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState(Math.max(0, KIND_VALUES.indexOf(edit?.kind ?? 'kosten')));
  const monthlyCents = yearlyCents != null ? Math.round(yearlyCents / 12) : 0;

  // The next first-of-month for april (0) or oktober (1); "anders" keeps the stored date.
  function nextDueFor(choice: number): string | null {
    if (choice === 2) return edit?.nextDue ?? null;
    const m = choice === 0 ? 4 : 10;
    return nextFirstOfMonth(m, getClock()());
  }
  const saving = useRef(false); // a second tap while the first save runs does nothing (the sheet stays open until it is stored)
  async function saveProvision() {
    if (demo) { closeSheet(); return showToast(t('saved', lang)); }
    if (yearlyCents == null || yearlyCents <= 0) return setError(t('enter-an-amount', lang));
    // An unchanged name keeps the stored (Dutch source) label; a typed one is stored as typed.
    const label = edit && name === trStored(edit.label, lang) ? edit.label : name.trim() || t('yearly-fixed-cost', 'en');
    const nextDue = edit && month === (dueMonth === 4 ? 0 : dueMonth === 10 ? 1 : 2) ? edit.nextDue : nextDueFor(month);
    if (saving.current) return;
    saving.current = true;
    try {
      await save.mutateAsync({ ...(edit && { id: edit.id }), label, annualAmountCents: yearlyCents, nextDue, kind: KIND_VALUES[kind] });
      closeSheet();
      toast(t('saved', lang));
    } catch (e) {
      log.error('plan.provision save failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    } finally {
      saving.current = false;
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void saveProvision(); }} />);

  return (
    <>
      <Txt style="title">{name}</Txt>
      <TextField label={t('name', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('per-year', lang)}</Txt>
        <AmountInput valueCents={yearlyCents} onChange={(c) => { setYearlyCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
      <FieldShell label={t('month', lang)}>
        <Segmented options={MONTH_OPTIONS.map((id) => t(id, lang))} value={month} onChange={setMonth} />
      </FieldShell>
      <Card padded={false} style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color.paper, boxShadow: [] }}>
        <KvRow k={t('set-aside-per-month', lang)} v={<MoneyText cents={monthlyCents} size="m" />} />
        <Txt style="meta" color={color['ink-2']}>{t('calculated-automatically-adjust-if-you-like', lang)}</Txt>
      </Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 8 }}>
        <Txt>{t('kind', lang)}</Txt>
        <View style={{ width: 200 }}>
          <Segmented options={KIND_OPTIONS.map((id) => t(id, lang))} value={kind} onChange={setKind} />
        </View>
      </View>
    </>
  );
}

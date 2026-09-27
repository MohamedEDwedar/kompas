import { useState } from 'react';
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
import { t, tr } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';
import { useSaveProvision } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';

// The potje the sheet edits (Plan → Potjes & kalender); absent for a new one.
export interface ProvisionEditRow { id: number; label: string; annualAmountCents: number; nextDue: string | null; kind?: (typeof KIND_VALUES)[number] }

const MONTH_OPTIONS = ['april', 'oktober', 'anders'] as const;
const KIND_OPTIONS = ['kosten', 'inkomen', 'admin'] as const;
// The stored Soort (provisions.kind) in segment order.
const KIND_VALUES = ['kosten', 'inkomen', 'admin'] as const;

// prototype/parts/5b-extra-sheets.html:42-53 Sheet/ProvisionEdit. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent) — the "Per maand opzij" card recomputes live from the yearly amount, same as
// the prototype's provCalc(this). Outside demo (Phase 2) it saves the potje; the month segment moves its
// next due date (april / oktober), "anders" keeps the one it has.
export function ProvisionEdit({ edit }: { edit?: ProvisionEditRow } = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, showToast: toast } = useOverlay();
  const showToast = useActionToast();
  const save = useSaveProvision();
  // Outside demo the sheet opens empty rather than on the demo's "APK + onderhoud € 400".
  const demo = useSession((s) => s.demo);
  const [name, setName] = useState(edit ? tr(edit.label, lang) : demo ? t('apk-onderhoud', lang) : '');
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
    const now = new Date();
    const y = now.getMonth() + 1 < m ? now.getFullYear() : now.getFullYear() + 1;
    return `${y}-${String(m).padStart(2, '0')}-01`;
  }
  async function saveProvision() {
    if (demo) { closeSheet(); return showToast(t('opgeslagen', lang)); }
    if (yearlyCents == null || yearlyCents <= 0) return setError(t('vul-een-bedrag-in', lang));
    // An unchanged name keeps the stored (Dutch source) label; a typed one is stored as typed.
    const label = edit && name === tr(edit.label, lang) ? edit.label : name.trim() || t('potje', 'nl');
    const nextDue = edit && month === (dueMonth === 4 ? 0 : dueMonth === 10 ? 1 : 2) ? edit.nextDue : nextDueFor(month);
    closeSheet();
    try {
      await save.mutateAsync({ ...(edit && { id: edit.id }), label, annualAmountCents: yearlyCents, nextDue, kind: KIND_VALUES[kind] });
      toast(t('opgeslagen', lang));
    } catch (e) {
      log.error('plan.provision save failed', String(e));
      toast(t('opslaan-mislukt-probeer-het-opnieuw', lang));
    }
  }

  useSheetSticky(<Button label={t('opslaan', lang)} variant="primary" onPress={() => { void saveProvision(); }} />);

  return (
    <>
      <Txt style="title">{name}</Txt>
      <TextField label={t('naam', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('per-jaar', lang)}</Txt>
        <AmountInput valueCents={yearlyCents} onChange={(c) => { setYearlyCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
      <FieldShell label={t('maand', lang)}>
        <Segmented options={MONTH_OPTIONS.map((id) => t(id, lang))} value={month} onChange={setMonth} />
      </FieldShell>
      <Card padded={false} style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color.paper, boxShadow: [] }}>
        <KvRow k={t('per-maand-opzij', lang)} v={<MoneyText cents={monthlyCents} size="m" />} />
        <Txt style="meta" color={color['ink-2']}>{t('automatisch-berekend-pas-aan-als-je-wilt', lang)}</Txt>
      </Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 8 }}>
        <Txt>{t('soort', lang)}</Txt>
        <View style={{ width: 200 }}>
          <Segmented options={KIND_OPTIONS.map((id) => t(id, lang))} value={kind} onChange={setKind} />
        </View>
      </View>
    </>
  );
}

import { useState, useRef } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { Segmented } from '../Segmented';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t, tr } from '@/i18n';
import { INCOME_BAND } from '@/i18n/compose';
import { HOUSEHOLDS, INCOME_BANDS, type Household, type IncomeBand } from '@/data/repos/nibudProfile';
import { useActionToast } from '@/hooks/useActionToast';
import { useSaveNibudProfile } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';

const HOUSEHOLD_LABEL: Record<Household, string> = { single: 'single', couple: 'couple', 'family-2': 'family' };

// Segment labels are the prototype's "Alleen / Samen / Gezin" (ids alleen, samen, gezin).
// prototype/parts/5b-extra-sheets.html Sheet/NibudProfile (decision #7, §5.11): household type and net income
// band. The bare sheet is the default profile: single, € 2.000–2.750.
export function NibudProfile({ household = 'single', band = '2000-2750' }: { household?: Household; band?: IncomeBand } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const save = useSaveNibudProfile();
  const [h, setH] = useState(Math.max(0, HOUSEHOLDS.indexOf(household)));
  const [b, setB] = useState<IncomeBand>(band);

  const saving = useRef(false); // a second tap while the first save runs does nothing (the sheet stays open until it is stored)
  async function onSave() {
    if (demo) { closeSheet(); return showToast(t('saved', lang)); }
    if (saving.current) return;
    saving.current = true;
    try {
      await save.mutateAsync({ household: HOUSEHOLDS[h], band: b });
      closeSheet();
      toast(t('saved', lang));
    } catch (e) {
      log.error('plan.nibud save failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    } finally {
      saving.current = false;
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{t('nibud-profile', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('sets-the-nibud-column-in-budgets', lang)}</Txt>
      <FieldShell label={t('household-type', lang)}>
        <Segmented options={HOUSEHOLDS.map((x) => t(HOUSEHOLD_LABEL[x], lang))} value={h} onChange={setH} />
      </FieldShell>
      <FieldShell label={t('net-income-per-month', lang)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {INCOME_BANDS.map((x) => <Chip key={x} variant="filter" label={tr(INCOME_BAND[x], lang)} pressed={b === x} onPress={() => setB(x)} />)}
        </View>
      </FieldShell>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 16 }}>{t('source-nibud-budget-handbook-an-amount-not-given', lang)}</Txt>
    </>
  );
}

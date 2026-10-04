import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useToday } from '@/hooks/useToday';
import { useCategories } from '@/hooks/useCategories';
import { useAddCash } from '@/hooks/usePlanWrites';
import { log } from '@/lib/log';
import { t, trStored } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/5-sheets.html:44-51 Sheet/Cash's chip filter is a curated 5, not the demo's full 7
// budget categories (matches Boodschappen/Koffie & snacks/Uit eten/Vervoer/Overig, in that order — a cash
// purchase is rarely Bezorgd or Kleding, which the prototype leaves out here even though it budgets them).
// Deliberate inconsistency with Check.tsx (reviewer ruling, fix round 1): Check stays data-driven (all 7)
// because its select is collapsed either way; here the chips are visibly laid out, so the extra two
// wrapped to a 3rd row and failed the visual gate — the curated 5 is a real, gate-verified layout choice.
const CASH_CATEGORY_KEYS = [CATEGORY_KEY.groceries, CATEGORY_KEY.coffee, CATEGORY_KEY.eatingOut, CATEGORY_KEY.transport, CATEGORY_KEY.other];

// Sheet/Cash: amount, that category filter (Boodschappen pressed by default, matching the prototype),
// an optional note. Demo mode: Save only closes the sheet and toasts. Outside demo (Phase 6b, §15.14) the five
// come from the taxonomy (a cash category needs no budget) and Save notes the purchase as variable spend.
export function Cash() {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const add = useAddCash();
  const { data: model } = useToday();
  const { data: taxonomy } = useCategories();
  const allCategories = demo
    ? model?.categories ?? []
    : (taxonomy ?? []).map((c) => ({ categoryKey: c.key, label: c.label }));
  const categories = CASH_CATEGORY_KEYS.flatMap((key) => allCategories.filter((c) => c.categoryKey === key));
  const [amountCents, setAmountCents] = useState<number | null>(null);
  const [categoryKey, setCategoryKey] = useState<string>(CATEGORY_KEY.groceries);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function onSave() {
    if (demo) { closeSheet(); return showToast(t('cash-recorded', lang)); }
    if (amountCents == null || amountCents <= 0) return setError(t('enter-an-amount', lang));
    closeSheet();
    try {
      await add.mutateAsync({ amountCents, categoryKey, note: note.trim() || null });
      toast(t('cash-recorded', lang));
    } catch (e) {
      log.error('cash.add failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{t('cash', lang)}</Txt>
      <View style={{ marginTop: 16 }}>
        <AmountInput valueCents={amountCents} onChange={(c) => { setAmountCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('category', lang)}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {categories.map((c) => (
            <Chip key={c.categoryKey} variant="filter" label={trStored(c.label, lang)} pressed={categoryKey === c.categoryKey} onPress={() => setCategoryKey(c.categoryKey)} />
          ))}
        </View>
      </View>
      <TextField label={t('note', lang)} value={note} onChangeText={setNote} placeholder={t('optional', lang)} />
    </>
  );
}

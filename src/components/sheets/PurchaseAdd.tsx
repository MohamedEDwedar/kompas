import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useState, useRef } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Segmented } from '../Segmented';
import { Chip } from '../Chip';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { labelIdOf } from '@/i18n/keyIds';
import { useActionToast } from '@/hooks/useActionToast';
import { useAddPurchase } from '@/hooks/useLiabilityWrites';
import { log } from '@/lib/log';

const PLAN_OPTIONS = ['pay-later-30-days', 'in-3-parts'] as const;
const PLAN_OF = ['pay_later_30', 'in_3'] as const;
const CATEGORY_OPTIONS = [CATEGORY_KEY.clothing, CATEGORY_KEY.other, CATEGORY_KEY.groceries] as const;

// prototype/parts/5b-extra-sheets.html:81-92 Sheet/PurchaseAdd. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent).
export function PurchaseAdd() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  // Demo: the prototype's toast. Outside demo (Phase 4) the purchase is stored (it counts as spend today).
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const add = useAddPurchase();
  const [shop, setShop] = useState('');
  const [amountCents, setAmountCents] = useState<number | null>(null);
  const [plan, setPlan] = useState(0);
  const [category, setCategory] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const saving = useRef(false); // a second tap while the first save runs does nothing (the sheet stays open until it is stored)
  async function onAdd() {
    if (demo) { closeSheet(); return showToast(t('purchase-added', lang)); }
    if (amountCents == null || amountCents <= 0) return setError(t('enter-an-amount', lang));
    if (saving.current) return;
    saving.current = true;
    try {
      await add.mutateAsync({ merchant: shop.trim() || t('klarna', 'en'), amountCents, plan: PLAN_OF[plan], categoryKey: CATEGORY_OPTIONS[category] });
      closeSheet();
      toast(t('purchase-added', lang));
    } catch (e) {
      log.error('purchase.add failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    } finally {
      saving.current = false;
    }
  }

  useSheetSticky(<Button label={t('add', lang)} variant="primary" onPress={() => { void onAdd(); }} />);

  return (
    <>
      <Txt style="title">{t('klarna-purchase', lang)}</Txt>
      <TextField label={t('shop', lang)} value={shop} onChangeText={setShop} placeholder={t('e-g-zalando', lang)} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('amount', lang)}</Txt>
        <AmountInput valueCents={amountCents} onChange={(c) => { setAmountCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
      <FieldShell label={t('plan', lang)}>
        <Segmented options={PLAN_OPTIONS.map((id) => t(id, lang))} value={plan} onChange={setPlan} />
      </FieldShell>
      <FieldShell label={t('category', lang)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {CATEGORY_OPTIONS.map((id, i) => (
            <Chip key={id} label={t(labelIdOf(id), lang)} variant="filter" pressed={category === i} onPress={() => setCategory(i)} />
          ))}
        </View>
      </FieldShell>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
        {t('counts-fully-as-spend-now-not-as-a-first-instalm', lang)}
      </Txt>
    </>
  );
}

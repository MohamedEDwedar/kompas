import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useRef, useState } from 'react';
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
import { useDeletePurchase, useUpdatePurchase } from '@/hooks/useLiabilityWrites';
import { log } from '@/lib/log';

const PLAN_OPTIONS = ['pay-in-30-days', 'in-3-parts'] as const;
const PLAN_OF = ['pay_later_30', 'in_3'] as const;
const CATEGORY_OPTIONS = [CATEGORY_KEY.clothing, CATEGORY_KEY.other, CATEGORY_KEY.groceries] as const;

// prototype/parts/5b-extra-sheets.html Sheet/PurchaseEdit: a purchase added by hand, edited (shop, amount, plan, category) or deleted (asks first;
// "the receipt stays": a mail order's receipt is not touched). Demo mode: no props, the prototype's Zalando values; it only closes and toasts.
export function PurchaseEdit({ liabilityPurchaseId, merchant, amountCents: amount0, plan: plan0, categoryKey: category0 }: {
  liabilityPurchaseId?: number; merchant?: string; amountCents?: number; plan?: 'pay_later_30' | 'in_3'; categoryKey?: string;
} = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const toast = useOverlay((s) => s.showToast);
  const real = !demo && liabilityPurchaseId != null;
  const update = useUpdatePurchase();
  const remove = useDeletePurchase();
  const [shop, setShop] = useState(demo ? 'Zalando' : merchant ?? '');
  const [amountCents, setAmountCents] = useState<number | null>(demo ? 20600 : amount0 ?? null);
  const [plan, setPlan] = useState(plan0 === 'in_3' ? 1 : 0);
  const [category, setCategory] = useState(Math.max(0, CATEGORY_OPTIONS.indexOf((category0 ?? CATEGORY_KEY.clothing) as (typeof CATEGORY_OPTIONS)[number])));
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);

  async function onSave() {
    if (!real) { closeSheet(); return toast(t('saved', lang)); }
    if (amountCents == null || amountCents <= 0) return setError(t('enter-an-amount', lang));
    if (saving.current) return;
    saving.current = true;
    try {
      await update.mutateAsync({ id: liabilityPurchaseId!, merchant: shop.trim() || merchant || t('klarna', 'en'), amountCents, plan: PLAN_OF[plan], categoryKey: CATEGORY_OPTIONS[category] });
      closeSheet();
      toast(t('saved', lang));
    } catch (e) {
      log.error('purchase.update failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    } finally {
      saving.current = false;
    }
  }
  // Delete asks first; the safe choice (Cancel) has the focus.
  function onDelete() {
    openDialog('delete-purchase', {
      title: t('remove-from-outstanding-2', lang),
      body: t('it-is-removed-from-what-you-owe-the-receipt-stay', lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        { label: t('remove', lang), variant: 'danger', onPress: async () => {
          closeDialog();
          closeSheet();
          if (real) {
            try { await remove.mutateAsync(liabilityPurchaseId!); } catch (e) { log.error('purchase.delete failed', String(e)); return toast(t('couldn-t-save-try-again', lang)); }
          }
          toast(t('removed-from-outstanding', lang));
        } },
      ],
    });
  }

  useSheetSticky(
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
      <View style={{ flex: 1 }}><Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} /></View>
      <View style={{ flex: 1 }}><Button label={t('remove-from-outstanding', lang)} variant="text" color={color.over} style={{ alignSelf: 'stretch' }} onPress={onDelete} /></View>
    </View>,
  );

  return (
    <>
      <Txt style="title">{t('klarna-receipt', lang)}</Txt>
      <TextField label={t('shop', lang)} value={shop} onChangeText={setShop} testID="purchase-edit-shop" />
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
        {t('only-the-instalments-count-in-what-is-left-to-sp', lang)}
      </Txt>
    </>
  );
}

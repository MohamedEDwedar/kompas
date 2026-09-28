import { useState } from 'react';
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
import { paymentSeenFor } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { useAssignPurchase } from '@/hooks/useLiabilityWrites';
import { log } from '@/lib/log';
import { LIABILITY_PURCHASES } from '@/data/demo/liabilities';

const PLAN_OPTIONS = ['pay-later-30-days', 'in-3-parts'] as const;
const PLAN_OF = ['pay_later_30', 'in_3'] as const;
const CATEGORY_OPTIONS = ['kleding', 'overig', 'boodschappen'] as const;
// The amount field's seed text in AmountInput's own input notation (a decimal comma, as the prototype's amount inputs in
// every language), not a displayed amount.
const asText = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

export interface PurchaseAssignProps { liabilityId: number | null; label: string; amountCents: number; date: string }
// Opened without props (the `?sheet=` link the visual gate uses): the prototype's own demo row.
const DEMO_ROW = LIABILITY_PURCHASES.find((p) => p.chip === 'unknown')!.assign!;

// prototype/parts/5b-extra-sheets.html Sheet/PurchaseAssign (UI spec §5.40, §12 item 21): the shop behind a
// provider's payment the bank showed without a purchase. PurchaseAdd's fields, with the payment filled in.
export function PurchaseAssign({ liabilityId = DEMO_ROW.liabilityId, label = DEMO_ROW.label, amountCents: seenCents = DEMO_ROW.amountCents, date = DEMO_ROW.date }: Partial<PurchaseAssignProps>) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const assign = useAssignPurchase();
  const [shop, setShop] = useState('');
  const [amountCents, setAmountCents] = useState<number | null>(seenCents);
  const [plan, setPlan] = useState(0);
  const [category, setCategory] = useState(0);
  const [error, setError] = useState<{ shop?: string; amount?: string }>({});

  async function onSave() {
    if (demo || liabilityId == null) { closeSheet(); return showToast(t('shop-assigned', lang)); }
    if (!shop.trim()) return setError({ shop: t('enter-the-shop', lang) });
    if (amountCents == null || amountCents <= 0) return setError({ amount: t('enter-an-amount', lang) });
    closeSheet();
    try {
      await assign.mutateAsync({ liabilityId, merchant: shop.trim(), amountCents, plan: PLAN_OF[plan], categoryKey: CATEGORY_OPTIONS[category], date });
      showToast(t('shop-assigned', lang));
    } catch (e) {
      log.error('purchase.assign failed', String(e));
      showToast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{t('assign-a-shop', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{paymentSeenFor(label, formatCents(seenCents, { lang }), formatDay(date, 'en'), lang)}</Txt>
      <TextField label={t('shop', lang)} value={shop} onChangeText={(v) => { setShop(v); setError({}); }} placeholder={t('e-g-zalando', lang)} />
      {error.shop ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error.shop}</Txt> : null}
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('purchase-amount', lang)}</Txt>
        <AmountInput label={t('purchase-amount', lang)} valueCents={amountCents} initialText={asText(seenCents)} onChange={(c) => { setAmountCents(c); setError({}); }} />
        {error.amount ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error.amount}</Txt> : null}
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
        {t('counts-as-spending-on-the-day-of-the-first-payme', lang)}
      </Txt>
    </>
  );
}

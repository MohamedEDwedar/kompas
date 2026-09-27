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
import { useActionToast } from '@/hooks/useActionToast';
import { useAddPurchase } from '@/hooks/useLiabilityWrites';
import { log } from '@/lib/log';

const PLAN_OPTIONS = ['betaal-later-30-dagen', 'in-3-delen'] as const;
const PLAN_OF = ['pay_later_30', 'in_3'] as const;
const CATEGORY_OPTIONS = ['kleding', 'overig', 'boodschappen'] as const;

// prototype/parts/5b-extra-sheets.html:81-92 Sheet/PurchaseAdd. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent).
export function PurchaseAdd() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, showToast: toast } = useOverlay();
  // Demo: the prototype's toast. Outside demo (Phase 4) the purchase is stored (it counts as spend today).
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const add = useAddPurchase();
  const [shop, setShop] = useState('');
  const [amountCents, setAmountCents] = useState<number | null>(null);
  const [plan, setPlan] = useState(0);
  const [category, setCategory] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function onAdd() {
    if (demo) { closeSheet(); return showToast(t('aankoop-toegevoegd', lang)); }
    if (amountCents == null || amountCents <= 0) return setError(t('vul-een-bedrag-in', lang));
    closeSheet();
    try {
      await add.mutateAsync({ merchant: shop.trim() || t('klarna', 'nl'), amountCents, plan: PLAN_OF[plan], categoryKey: CATEGORY_OPTIONS[category] });
      toast(t('aankoop-toegevoegd', lang));
    } catch (e) {
      log.error('purchase.add failed', String(e));
      toast(t('opslaan-mislukt-probeer-het-opnieuw', lang));
    }
  }

  useSheetSticky(<Button label={t('toevoegen', lang)} variant="primary" onPress={() => { void onAdd(); }} />);

  return (
    <>
      <Txt style="title">{t('klarna-aankoop', lang)}</Txt>
      <TextField label={t('winkel', lang)} value={shop} onChangeText={setShop} placeholder={t('bijv-zalando', lang)} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('bedrag', lang)}</Txt>
        <AmountInput valueCents={amountCents} onChange={(c) => { setAmountCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
      <FieldShell label={t('plan', lang)}>
        <Segmented options={PLAN_OPTIONS.map((id) => t(id, lang))} value={plan} onChange={setPlan} />
      </FieldShell>
      <FieldShell label={t('categorie', lang)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {CATEGORY_OPTIONS.map((id, i) => (
            <Chip key={id} label={t(id, lang)} variant="filter" pressed={category === i} onPress={() => setCategory(i)} />
          ))}
        </View>
      </FieldShell>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
        {t('telt-nu-volledig-mee-als-uitgave-niet-als-eerste', lang)}
      </Txt>
    </>
  );
}

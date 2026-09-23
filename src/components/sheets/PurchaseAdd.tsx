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

const PLAN_OPTIONS = ['betaal-later-30-dagen', 'in-3-delen'] as const;
const CATEGORY_OPTIONS = ['kleding', 'overig', 'boodschappen'] as const;

// prototype/parts/5b-extra-sheets.html:81-92 Sheet/PurchaseAdd. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent).
export function PurchaseAdd() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const [shop, setShop] = useState('');
  const [amountCents, setAmountCents] = useState<number | null>(null);
  const [plan, setPlan] = useState(0);
  const [category, setCategory] = useState(0);

  useSheetSticky(<Button label={t('toevoegen', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('aankoop-toegevoegd', lang)); }} />);

  return (
    <>
      <Txt style="title">{t('klarna-aankoop', lang)}</Txt>
      <TextField label={t('winkel', lang)} value={shop} onChangeText={setShop} placeholder={t('bijv-zalando', lang)} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('bedrag', lang)}</Txt>
        <AmountInput valueCents={amountCents} onChange={setAmountCents} />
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

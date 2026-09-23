import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { FieldShell, TextField } from '../primitives/Field';
import { useFocusRing } from '../primitives/focusRing';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { aliases } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';

// The subcategory chip row's ids, in prototype/parts/5b-extra-sheets.html:36 order.
const SUBCATEGORIES = ['fruit', 'groente', 'zuivel-eieren', 'vlees-vis', 'brood', 'snacks-zoet', 'dranken', 'kant-en-klaar-2', 'huishouden-2'] as const;
type SubcategoryKey = (typeof SUBCATEGORIES)[number];

// prototype/parts/5b-extra-sheets.html:29-40 Sheet/ItemEdit (task-10-brief.md). Demo mode: saving only
// closes the sheet and toasts, like every Task 8/9 sheet — no persistence yet. There is no product/
// subcategory/alias data model (a receipt item only carries name/qty/kind, src/data/repos/receipts.ts's
// ReceiptDetail type), so `product`/`aliasCount`/`subcategoryKey` always default to the prototype's own
// seed values regardless of which real receipt row opened this sheet — only `name`/`priceCents` come
// from the pressed row (ReceiptReview passes them; the bare `/?sheet=sh-item-edit` visual-gate route
// opens with no props at all, landing on the same defaults the prototype itself shows).
// Outside demo none of those seed values apply: the row's own name/price or empty fields, no alias chip,
// no subcategory picked and no "3 eerdere artikelen" line.
export function ItemEdit({ name: initialName, priceCents: initialPriceCents, product, aliasCount, subcategoryKey }: {
  name?: string;
  priceCents?: number;
  product?: string;
  aliasCount?: number;
  subcategoryKey?: SubcategoryKey;
}) {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  const { ring, inputStyle, focusProps } = useFocusRing();
  const { closeSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const [name, setName] = useState(initialName ?? (demo ? t('kipfilet-600g', lang) : ''));
  const [priceCents, setPriceCents] = useState<number | null>(initialPriceCents ?? (demo ? 649 : null));
  const [productText, setProductText] = useState(product ?? (demo ? 'kipfilet' : ''));
  const [sub, setSub] = useState<SubcategoryKey | null>(subcategoryKey ?? (demo ? 'vlees-vis' : null));
  const shownAliases = aliasCount ?? (demo ? 2 : null);

  useSheetSticky(<Button label={t('opslaan', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('artikel-opgeslagen', lang)); }} />);

  return (
    <>
      <Txt style="title">{t('artikel-bewerken', lang)}</Txt>
      <TextField label={t('naam-op-de-bon', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('prijs', lang)}</Txt>
        <AmountInput valueCents={priceCents} onChange={setPriceCents} />
      </View>
      <FieldShell label={t('product', lang)}>
        <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, borderRadius: radius.input, backgroundColor: color.sheet, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 14 }, ring]}>
          <TextInput
            value={productText}
            onChangeText={setProductText}
            accessibilityLabel={t('product', lang)}
            {...focusProps}
            style={[inputStyle, { flex: 1, minWidth: 0, fontSize: 16, color: color.ink, fontFamily: fontFamily(lang, '400') }]}
          />
          {shownAliases != null && <Chip label={aliases(shownAliases, lang)} sm />}
        </View>
      </FieldShell>
      <FieldShell label={t('subcategorie', lang)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SUBCATEGORIES.map((key) => (
            <Chip key={key} label={t(key, lang)} variant="filter" pressed={sub === key} onPress={() => setSub(key)} />
          ))}
        </View>
      </FieldShell>
      {demo && (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
          {t('wordt-ook-toegepast-op-3-eerdere-artikelen-met-d', lang)}
        </Txt>
      )}
    </>
  );
}

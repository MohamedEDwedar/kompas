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
import { aliases, alsoAppliedToEarlier } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';
import { useItemEditContext } from '@/hooks/useItemEdit';
import { useSaveItem } from '@/hooks/useReceiptWrites';
import { log } from '@/lib/log';

// The subcategory chip row's ids, in prototype/parts/5b-extra-sheets.html:36 order.
const SUBCATEGORIES = ['fruit', 'vegetables', 'dairy-eggs', 'meat-fish', 'bread', 'snacks-sweets', 'drinks', 'ready-made-2', 'household-2-2'] as const;
type SubcategoryKey = (typeof SUBCATEGORIES)[number];
// Each chip's stored subcategory (src/data/seed/subcategories.ts, Groceries).
const SUBCATEGORY_NAME: Record<SubcategoryKey, string> = {
  fruit: 'Fruit', vegetables: 'Groente', 'dairy-eggs': 'Zuivel & eieren', 'meat-fish': 'Vlees & vis', bread: 'Brood',
  'snacks-sweets': 'Snacks & zoet', drinks: 'Frisdrank & koffie', 'ready-made-2': 'Kant-en-klaar', 'household-2-2': 'Huishouden',
};
const keyOfSubcategory = (name: string | null | undefined) => (Object.keys(SUBCATEGORY_NAME) as SubcategoryKey[]).find((k) => SUBCATEGORY_NAME[k] === name) ?? null;

// prototype/parts/5b-extra-sheets.html:29-40 Sheet/ItemEdit (task-10-brief.md). Demo mode: saving only
// closes the sheet and toasts, like every Task 8/9 sheet — no persistence yet. There is no product/
// subcategory/alias data model (a receipt item only carries name/qty/kind, src/data/repos/receipts.ts's
// ReceiptDetail type), so `product`/`aliasCount`/`subcategoryKey` always default to the prototype's own
// seed values regardless of which real receipt row opened this sheet — only `name`/`priceCents` come
// from the pressed row (ReceiptReview passes them; the bare `/?sheet=sh-item-edit` visual-gate route
// opens with no props at all, landing on the same defaults the prototype itself shows).
// Outside demo none of those seed values apply: the row's own name/price or empty fields, no alias chip,
// no subcategory picked and no "3 eerdere artikelen" line.
// Outside demo with an `itemId` (Phase 4) the sheet edits that stored line: name and price are saved, and a
// changed product or subcategory becomes a manual alias applied to every item with the same name.
export function ItemEdit({ name: initialName, priceCents: initialPriceCents, product, aliasCount, subcategoryKey, itemId }: {
  name?: string;
  priceCents?: number;
  product?: string;
  aliasCount?: number;
  subcategoryKey?: SubcategoryKey;
  itemId?: number;
  receiptId?: number;
}) {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  const { ring, inputStyle, focusProps } = useFocusRing();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  // Demo (and the bare sheet): the prototype's toast; a stored line saves first.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const real = !demo && itemId != null;
  const { data: ctx } = useItemEditContext(real ? itemId : undefined);
  const save = useSaveItem();
  const [name, setName] = useState(initialName ?? (demo ? t('chicken-fillet-600g', lang) : ''));
  const [priceCents, setPriceCents] = useState<number | null>(initialPriceCents ?? (demo ? 649 : null));
  const [productText, setProductText] = useState(product ?? (demo ? 'kipfilet' : ''));
  const [picked, setSub] = useState<SubcategoryKey | null>(subcategoryKey ?? (demo ? 'meat-fish' : null));
  // A stored line starts on its own subcategory once the context has loaded.
  const storedSub = keyOfSubcategory(ctx?.subcategory);
  const sub = picked ?? storedSub;
  const shownAliases = aliasCount ?? (demo ? 2 : real && ctx && ctx.aliasCount > 0 ? ctx.aliasCount : null);

  async function onSave() {
    closeSheet();
    if (!real) return showToast(t('item-saved', lang));
    const canonical = productText.trim();
    const changed = canonical !== (product ?? '') || sub !== storedSub;
    const correction = changed && canonical && sub ? { product: { canonical, subcategory: SUBCATEGORY_NAME[sub] } } : {};
    try {
      await save.mutateAsync({ id: itemId!, name: name.trim(), lineTotalCents: priceCents ?? 0, ...correction });
      toast(t('item-saved', lang));
    } catch (e) {
      log.error('receipt.item save failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{t('edit-item', lang)}</Txt>
      <TextField label={t('name-on-the-receipt', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('price', lang)}</Txt>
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
      <FieldShell label={t('subcategory', lang)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SUBCATEGORIES.map((key) => (
            <Chip key={key} label={t(key, lang)} variant="filter" pressed={sub === key} onPress={() => setSub(key)} />
          ))}
        </View>
      </FieldShell>
      {(demo || (real && ctx && ctx.sameName > 0)) && (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
          {demo ? t('also-applied-to-3-earlier-items-with-the-same-na', lang) : alsoAppliedToEarlier(ctx!.sameName, lang)}
        </Txt>
      )}
    </>
  );
}

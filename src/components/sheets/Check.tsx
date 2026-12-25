import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { SelectField, TextField } from '../primitives/Field';
import { Button } from '../Button';
import { AmountInput, textToCents } from '../AmountInput';
import { Verdict } from '../Verdict';
import { useSheetSticky } from '../Sheet';
import { useSession } from '@/state/session';
import { useTheme } from '@/lib/theme';
import { useOverlay } from '@/state/overlay';
import { useToday } from '@/hooks/useToday';
import { useCategories } from '@/hooks/useCategories';
import { checkVerdict } from '@/hooks/usePurchaseCheck';
import { t, trStored } from '@/i18n';
import { savedAsWishUntil } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { prefillAmount } from '@/lib/money';
import { useActionToast } from '@/hooks/useActionToast';
import { useAddWish } from '@/hooks/usePlanWrites';

// prototype/parts/5-sheets.html:16-25 Sheet/Check ("Can I afford it?", C2: "Save as wish" saves the wish right here, there is no Wish sheet) + 7-js.html runCheck(): amount, an optional variable
// category, then the live verdict. The default amount (€ 80) and category (Kleding) match the prototype's
// own defaults; every category the demo actually budgets is offered, not just the prototype's four —
// deliberately kept data-driven (reviewer ruling, fix round 1): the select is collapsed in the reference
// screenshot either way, the prototype's four options are demo shorthand, and a real affordability check
// must be able to hit any budget. Cash.tsx instead keeps the prototype's curated five chips, since those
// are visibly laid out (not collapsed) and the extra two categories failed the visual gate there.
//
// The category field opens sh-category-pick (the category sheet's pick mode, prototype 5-sheets.html,
// decision 2026-09-23). Only one sheet shows at a time, so picking reopens this
// sheet with the choice and the amount as typed (`categoryKey`/`amountText` props); without props it
// starts on the prototype's defaults, "80" and Kleding — in demo only: outside demo it starts empty and
// shows no verdict until an amount is typed.
// `nameText` is the Name field as typed, carried over when the category picker reopens this sheet (owner, 10 Oct: Save as wish has a name field).
// Phase 6b Task 3: `label` is a product title shared into Kompas; it shows under the title and names the wish.
export function Check({ categoryKey, amountText: amountTextProp, label, nameText }: { categoryKey?: string | null; amountText?: string; label?: string; nameText?: string }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const amountText = amountTextProp ?? (demo ? prefillAmount(8000, { lang, whole: true }) : '');
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openSheet = useOverlay((s) => s.openSheet);
  // In demo the toast is the prototype's; outside demo the wish is stored (a shared title, else the category, names it).
  const showToast = useActionToast();
  const toast = useOverlay((s) => s.showToast);
  const add = useAddWish();
  const { data: model } = useToday();
  const [amountCents, setAmountCents] = useState<number | null>(() => textToCents(amountText, lang));
  const [text, setText] = useState(amountText);
  const [name, setName] = useState(nameText ?? label ?? '');
  const categories = model?.categories ?? [];
  const catKey = categoryKey === undefined ? (demo ? CATEGORY_KEY.clothing : null) : categoryKey;

  async function saveWish() {
    if (demo) { closeSheet(); return showToast(savedAsWishUntil('20 Sep', lang)); }
    if (amountCents == null || amountCents <= 0) return toast(t('enter-an-amount', lang));
    closeSheet();
    try {
      // The stored text is the source text; the display translates it (wishTitle / trStored).
      const wishLabel = name.trim() || label || catLabel || 'Wish';
      const { decideAfter } = await add.mutateAsync({ label: wishLabel, amountCents, categoryKey: catKey, url: null });
      toast(savedAsWishUntil(formatDay(decideAfter, 'en'), lang));
    } catch (e) {
      log.error('wishlist.add failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(
    // prototype/parts/5-sheets.html:24 `<div class="sticky btn-row">` — Sheet.tsx's own wrapper supplies
    // `.sticky`'s 16px padding-top; `.btn-row{margin-top:16px}` is a second, additive 16px this row
    // itself must carry (32px total above the buttons, not 16).
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
      {/* flex:1 goes on the wrapper, not Button's own style: Button wraps its content in a column-direction
          Press, so flex:1 passed straight to it resolves against that wrong axis and collapses its height
          (Dialog.tsx's action row already avoids this the same way). */}
      <View style={{ flex: 1 }}><Button label={t('save-as-wish', lang)} variant="primary" onPress={() => { void saveWish(); }} /></View>
      <View style={{ flex: 1 }}><Button label={t('close', lang)} variant="secondary" onPress={closeSheet} /></View>
    </View>,
  );

  // The picker lists every variable category (useCategories); only a budgeted one (useToday's categories)
  // adds the "Kleding staat dan op …" line. The field shows the picked category's name either way.
  const { data: allCategories } = useCategories();
  const category = categories.find((c) => c.categoryKey === catKey);
  const catLabel = category?.label ?? allCategories?.find((c) => c.key === catKey)?.label;

  const verdict = useMemo(() => checkVerdict(model, amountCents, catKey, lang), [model, amountCents, catKey, lang]);

  if (!model) return null;

  return (
    <>
      <Txt style="title">{t('can-i-afford-it', lang)}</Txt>
      {/* A shared product title is the owner's own data, shown as it came. */}
      {!!label && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{label}</Txt>}
      <View style={{ marginTop: 16 }}>
        <AmountInput valueCents={amountCents} onChange={(cents, typed) => { setAmountCents(cents); setText(typed); }} initialText={amountText} />
      </View>
      <SelectField
        label={t('category-optional', lang)}
        valueLabel={catKey && catLabel ? trStored(catLabel, lang) : '—'}
        onPress={() => openSheet('category-pick', {
          selectedKey: catKey,
          onSelect: (key: string | null) => openSheet('check', { categoryKey: key, amountText: text, label, nameText: name }, true),
          // Dismissing the picker (scrim) is a cancelled select: back to Check, unchanged, amount as typed.
          onDismiss: () => openSheet('check', { categoryKey: catKey, amountText: text, label, nameText: name }, true),
        }, true)}
      />
      <TextField label={t('name-optional', lang)} value={name} onChangeText={setName} placeholder={catKey && catLabel ? trStored(catLabel, lang) : undefined} />
      {verdict && <Verdict word={verdict.word as never} lines={verdict.lines as never} />}
    </>
  );
}

import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { SelectField } from '../primitives/Field';
import { Button } from '../Button';
import { AmountInput, textToCents } from '../AmountInput';
import { Verdict } from '../Verdict';
import { useSheetSticky } from '../Sheet';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useToday } from '@/hooks/useToday';
import { useCategories } from '@/hooks/useCategories';
import { purchaseCheck } from '@/engine/purchaseCheck';
import { t, tr } from '@/i18n';
import { daysOfAllowance, categoryAfter, thenPerDay, thenBelowZero } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/5-sheets.html:16-25 Sheet/Check + 7-js.html runCheck(): amount, an optional variable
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
export function Check({ categoryKey, amountText: amountTextProp }: { categoryKey?: string | null; amountText?: string }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const amountText = amountTextProp ?? (demo ? '80' : '');
  const { closeSheet, openSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const { data: model } = useToday();
  const [amountCents, setAmountCents] = useState<number | null>(() => textToCents(amountText));
  const [text, setText] = useState(amountText);
  const categories = model?.categories ?? [];
  const catKey = categoryKey === undefined ? (demo ? 'kleding' : null) : categoryKey;

  useSheetSticky(
    // prototype/parts/5-sheets.html:24 `<div class="sticky btn-row">` — Sheet.tsx's own wrapper supplies
    // `.sticky`'s 16px padding-top; `.btn-row{margin-top:16px}` is a second, additive 16px this row
    // itself must carry (32px total above the buttons, not 16).
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
      {/* flex:1 goes on the wrapper, not Button's own style: Button wraps its content in a column-direction
          Press, so flex:1 passed straight to it resolves against that wrong axis and collapses its height
          (Dialog.tsx's action row already avoids this the same way). */}
      <View style={{ flex: 1 }}><Button label={t('zet-op-wensenlijst', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('geparkeerd-tot-20-sep', lang)); }} /></View>
      <View style={{ flex: 1 }}><Button label={t('sluiten', lang)} variant="secondary" onPress={closeSheet} /></View>
    </View>,
  );

  // The picker lists every variable category (useCategories); only a budgeted one (useToday's categories)
  // adds the "Kleding staat dan op …" line. The field shows the picked category's name either way.
  const { data: allCategories } = useCategories();
  const category = categories.find((c) => c.categoryKey === catKey);
  const catLabel = category?.label ?? allCategories?.find((c) => c.key === catKey)?.label;

  const verdict = useMemo(() => {
    if (!model?.cycle || !model.explain || amountCents == null) return null;
    const amount = amountCents;
    const result = purchaseCheck({
      amountCents: amount,
      safeCents: model.explain.freeCents,
      perDayCents: model.explain.perDayCents,
      left: model.cycle.left,
      category: category ? { spentCents: category.spentCents, limitCents: category.limitCents, label: category.label } : undefined,
    });
    const lines = [daysOfAllowance(result.daysOfAllowance, lang)];
    if (category && result.categoryAfterCents != null) {
      lines.push(categoryAfter(category.label, formatCents(result.categoryAfterCents, { whole: true }), formatCents(category.limitCents, { whole: true }), lang));
    }
    lines.push(
      result.word === 'notNow'
        ? thenBelowZero(formatCents(amount - model.explain.freeCents, { whole: true }), lang)
        : thenPerDay(formatCents(Math.round(result.perDayAfterCents), { whole: true }), lang),
    );
    return { word: result.word, lines };
  }, [model, amountCents, category, lang]);

  if (!model) return null;

  return (
    <>
      <Txt style="title">{t('kan-ik-dit-betalen', lang)}</Txt>
      <View style={{ marginTop: 16 }}>
        <AmountInput valueCents={amountCents} onChange={(cents, typed) => { setAmountCents(cents); setText(typed); }} initialText={amountText} />
      </View>
      <SelectField
        label={t('categorie-optioneel', lang)}
        valueLabel={catKey && catLabel ? tr(catLabel, lang) : '—'}
        onPress={() => openSheet('category-pick', {
          selectedKey: catKey,
          onSelect: (key: string | null) => openSheet('check', { categoryKey: key, amountText: text }, true),
          // Dismissing the picker (scrim) is a cancelled select: back to Check, unchanged, amount as typed.
          onDismiss: () => openSheet('check', { categoryKey: catKey, amountText: text }, true),
        }, true)}
      />
      {verdict && <Verdict word={verdict.word} lines={verdict.lines} />}
    </>
  );
}

import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { PlanCard } from '../PlanCards';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { formatCents } from '@/lib/money';
import { isolateAmounts, t, tr } from '@/i18n';
import { verbatim } from '@/i18n/compose';
import { nameOf } from '@/lib/listText';
import { storeLabel } from '@/services/shopping/storeName';
import { log, safeErr } from '@/lib/log';
import { useListDetail } from '@/hooks/useListDetail';
import { useListPrices } from '@/hooks/usePriceCheck';
import type { PlanKind } from '@/engine/plans';
import { planStops, type PriceModel } from '@/services/shopping/prices';
import { defaultPlan, plansCoincide } from '@/services/shopping/planChoice';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/Plan: the three plans over the counted prices, each with its total,
// the stores it stops at, what it saves against the usual store and how many items it prices; choose one and the list is
// regrouped by store. Items without a counted price are left out of every plan equally.
const ORDER: { kind: PlanKind; id: string; title: string }[] = [
  { kind: 'two_stores', id: 'two', title: 'Best two stores' },
  { kind: 'per_item', id: 'item', title: 'Cheapest per item' },
  { kind: 'one_store', id: 'one', title: 'Best single store' },
];

/** The store with the most counted prices that still lacks one: "Lidl is not offered: it has no counted price for Appelsap 1 L." */
function notOffered(model: PriceModel, itemName: (id: number) => string): { store: string; item: string } | null {
  const priced = [...model.items.values()].filter((x) => x.best);
  const stores = [...new Set(priced.flatMap((x) => x.lines.map((l) => l.store)))].sort();
  const lacking = stores.map((store) => ({ store, missing: priced.filter((x) => !x.lines.some((l) => l.store === store)) })).filter((s) => s.missing.length > 0);
  if (!lacking.length) return null;
  lacking.sort((a, b) => a.missing.length - b.missing.length || (a.store < b.store ? -1 : 1));
  return { store: lacking[0].store, item: itemName(lacking[0].missing[0].itemId) };
}

export function PlanChooser({ listId }: { listId?: number } = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const d = useListDetail(String(listId ?? ''));
  const pr = useListPrices(String(listId ?? ''));
  const model = pr.model;
  const [picked, setPicked] = useState<PlanKind | null>(null);
  const sel = picked ?? (model ? defaultPlan(model, d.list?.chosenPlan) : 'two_stores');

  const use = () => {
    pr.choose(sel).then(closeSheet, (e) => { log.error('plan choose failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); });
  };
  useSheetSticky(<Button label={tr('Use this plan', lang)} variant="primary" onPress={use} />);
  if (!model) return null;

  const money = (c: number) => formatCents(c, { lang });
  const label = (store: string) => storeLabel(store, d.model?.storeNames);
  const nameById = (id: number) => { const i = d.items?.find((x) => x.id === id); return i ? nameOf(i, lang) : ''; };
  const two = model.plans.two_stores;
  const unpriced = (d.items ?? []).filter((i) => !model.items.get(i.id)?.best);
  const missing = notOffered(model, nameById);

  const note = (kind: PlanKind): string | undefined => {
    const stops = planStops(model.plans[kind], model).length;
    if (kind === 'per_item' && stops === 3 && model.plans.per_item.totalCents < two.totalCents) return isolateAmounts(verbatim('Three stops. Saves VALUE more than two stores.', money(two.totalCents - model.plans.per_item.totalCents), lang), lang);
    if (kind === 'one_store' && missing && model.plans.one_store.notHere.length === 0) return tr('VALUE is not offered: it has no counted price for ITEM.', lang).replace('VALUE', () => label(missing.store)).replace('ITEM', () => missing.item);
    return undefined;
  };

  return (
    <>
      <Txt style="title">{tr('Plans', lang)}</Txt>
      {model.usual ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{verbatim('Compared with your usual store, VALUE', label(model.usual), lang)}</Txt> : null}
      {plansCoincide(model) ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{tr('Some of these plans are the same: the same stores are cheapest.', lang)}</Txt> : null}
      <View accessibilityRole="radiogroup" style={{ gap: 12 }}>
        {ORDER.map(({ kind, id, title }) => {
          const plan = model.plans[kind];
          return (
            <PlanCard key={kind} id={id} title={tr(title, lang)} cents={plan.totalCents} stores={planStops(plan, model).map((x) => label(x.store))}
              saves={plan.savingCents != null && plan.savingCents > 0 ? `${tr('saves', lang)} ${money(plan.savingCents)}` : undefined}
              priced={tr(`${plan.priced - plan.notHere.length} of ${plan.priced + plan.unpriced} items priced`, lang)} note={note(kind)} selected={sel === kind} onPress={() => setPicked(kind)} />
          );
        })}
      </View>
      {unpriced.length > 0 && (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{`${tr('No price for', lang)} ${unpriced.map((i) => nameOf(i, lang)).join(', ')}\n${tr('It is left out of every plan equally.', lang)}`}</Txt>
      )}
    </>
  );
}

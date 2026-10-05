import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { LtrText } from '../primitives/LtrText';
import { FieldShell, TextField } from '../primitives/Field';
import { AmountInput } from '../AmountInput';
import { MoneyText } from '../MoneyText';
import { Segmented } from '../Segmented';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useSaveSplit, useShareSplitSetup } from '@/hooks/useShareSplit';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { splitFixedNote } from '@/i18n/compose';
import { shareOf, validateSplit, type SplitMode } from '@/engine/split';
import { log } from '@/lib/log';
import { localizeText, t, trStored } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareSplit: one shared cost, 50 / 50, by income or custom, with each side's amount;
// by income asks for my own income only (each member enters theirs on their phone). Bare, it is the prototype's Internet & TV.
// Task 3 opens it for a fixed cost (`cost`); the purchase variant (Task 4) reuses the same preview and income field.
export interface SplitCost {
  attachedId: number; label: string; amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly'; dueDay: number | null; dueMonth: number | null; categoryKey: string;
  /** The split already saved, when this edits one. */
  current?: { mode: SplitMode; percents?: Record<string, number>; since: string };
}
/** A purchase you paid (Screen/TransactionDetail's "Split with the household"): its split is frozen into shares when saved. */
export interface SplitPurchase {
  attachedId: number; label: string; amountCents: number; day: string; purchaseShareId: string;
  /** The bank debit this is a split of when it has no purchase row yet (attachedId 0): the row is made on Save. */
  transactionId?: number;
  current?: { mode: SplitMode; percents?: Record<string, number> };
}
const DEMO_PURCHASE: SplitPurchase = { attachedId: 0, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12', purchaseShareId: '0'.repeat(32) };
const MODES: SplitMode[] = ['equal', 'income', 'custom'];

/** The Custom frame: the prototype's Internet & TV with 60 and 30 typed, which makes 90 and keeps Save off. */
export const ShareSplitCustom = () => <ShareSplit custom />;
/** The purchase frame: Albert Heijn, 12 Sep, paid by you € 67,42, 50 / 50. */
export const ShareSplitPurchase = ({ purchase }: { purchase?: SplitPurchase }) => <ShareSplit purchase={purchase ?? DEMO_PURCHASE} />;

export function ShareSplit({ cost, custom, purchase }: { cost?: SplitCost; custom?: boolean; purchase?: SplitPurchase } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, radius } = useTheme();
  const now = useClock();
  const { closeSheet, showToast } = useOverlay();
  const setup = useShareSplitSetup().data;
  const save = useSaveSplit();
  const bare = !cost && !purchase; // the demo's frame: Internet & TV at 54,95 by income
  const label = purchase?.label ?? cost?.label ?? 'Internet & TV';
  const amountCents = purchase?.amountCents ?? cost?.amountCents ?? 5495;
  const current = purchase?.current ?? cost?.current;
  const [mode, setMode] = useState<SplitMode>(current?.mode ?? (custom ? 'custom' : bare ? 'income' : 'equal'));
  const me = setup?.me ?? '';
  // My income for splitting: what I entered, else the main income source per month (so a first split needs no typing).
  const myIncome = setup?.members.find((m) => m.id === me)?.splitIncomeCents ?? setup?.mainIncomeCents ?? null;
  const [income, setIncome] = useState<number | null | undefined>(undefined); // undefined: not touched
  const effectiveIncome = income !== undefined ? income : myIncome;
  const [pct, setPct] = useState<Record<string, string>>(() => custom ? { me: '60', sara: '30' } : Object.fromEntries(Object.entries(current?.percents ?? {}).map(([id, p]) => [id, String(p)])));
  const members = setup?.members ?? [];
  const ids = members.map((m) => m.id);
  const percents = Object.fromEntries(ids.map((id) => [id, Number((pct[id] ?? '').replace(',', '.')) || 0]));
  const valid = mode !== 'custom' || validateSplit({ mode, percents }, ids) === 'ok';

  const preview = useMemo(() => {
    if (!setup || !valid) return null;
    const incomes = Object.fromEntries(members.map((m) => [m.id, m.id === me ? effectiveIncome : m.splitIncomeCents]));
    const r = shareOf(amountCents, { mode, percents: mode === 'custom' ? percents : undefined }, ids, incomes, me);
    const total = amountCents || 1;
    const order = [me, ...ids.filter((id) => id !== me)];
    return { shares: r.shares, ratio: order.map((id) => Math.round((100 * (r.shares.get(id) ?? 0)) / total)).join(' / ') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setup, mode, effectiveIncome, pct, valid, amountCents]);

  const saving = useRef(false); // set at once: the sticky button's handler is only refreshed after a render, so a second tap can still reach it
  async function onSave() {
    if (saving.current) return;
    if (demo || (!cost && !purchase) || !setup) { closeSheet(); return showToast(t('saved', lang)); }
    saving.current = true;
    try {
      await save.mutateAsync({
        input: purchase ? {
          kind: 'purchase', attachedId: purchase.attachedId, label: purchase.label, amountCents: purchase.amountCents, payerId: me, mode, percents: mode === 'custom' ? percents : null,
          shares: Object.fromEntries(preview!.shares), purchaseShareId: purchase.purchaseShareId, since: purchase.day,
        } : {
          kind: 'commitment', attachedId: cost!.attachedId, label: cost!.label, amountCents: cost!.amountCents, payerId: me, mode, percents: mode === 'custom' ? percents : null,
          since: cost!.current?.since ?? amsterdamDay(now), cadence: cost!.cadence, dueDay: cost!.dueDay, dueMonth: cost!.dueMonth, categoryKey: cost!.categoryKey,
        },
        income: mode === 'income' ? effectiveIncome ?? undefined : undefined,
        purchaseOf: purchase?.attachedId === 0 ? purchase.transactionId : undefined,
      });
      closeSheet();
      showToast(t('saved', lang));
    } catch (e) {
      log.warn('share: split save failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    } finally { saving.current = false; }
  }
  useSheetSticky(<Button label={t('save', lang)} variant="primary" disabled={!valid || !setup || save.isPending || (!demo && !cost && !purchase)} onPress={() => { void onSave(); }} />);

  const others = members.filter((m) => m.id !== me);
  return (
    <>
      <Txt style="title">{trStored(label, lang)}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
        <Txt style="meta" color={color['ink-2']}>{purchase ? `${formatDay(purchase.day, lang)} · ${t('paid-by-you', lang)}` : t(cost?.cadence ?? 'monthly', lang)}</Txt>
        <MoneyText cents={amountCents} size="meta" color={color['ink-2']} />
      </View>
      <View style={{ marginTop: 16 }}>
        <Segmented options={['50 / 50', t('by-income', lang), t('custom', lang)]} value={MODES.indexOf(mode)} onChange={(i) => setMode(MODES[i])} />
      </View>
      {mode === 'income' && setup && (
        <FieldShell label={t('your-income-for-splitting', lang)}>
          <AmountInput label={t('your-income-for-splitting', lang)} valueCents={myIncome} onChange={(c) => setIncome(c ?? undefined)} />
          <Txt style="small" color={color['ink-2']} textStyle={{ marginTop: 6, marginHorizontal: 4 }}>{t('per-month-you-enter-only-your-own-income-each-me', lang)}</Txt>
        </FieldShell>
      )}
      {mode === 'custom' && members.map((m) => (
        <TextField key={m.id} label={m.id === me ? t('your-share', lang) : trStored(m.name, lang)} value={pct[m.id] ?? ''} onChangeText={(v) => setPct((p) => ({ ...p, [m.id]: v }))} keyboardType="decimal-pad" placeholder="%" />
      ))}
      {mode === 'custom' && (
        <View style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color.paper, borderRadius: radius.card }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
            <Txt style="meta" color={color['ink-2']}>{t('total', lang)}</Txt>
            <LtrText style="amount">{localizeText(`${Math.round(Object.values(percents).reduce((a, b) => a + b, 0) * 100) / 100} %`, lang)}</LtrText>
          </View>
          {!valid && <Txt style="meta" color={color['ink-2']}>{t('the-percentages-must-add-up-to-100', lang)}</Txt>}
        </View>
      )}
      {preview && (
        <View style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color.paper, borderRadius: radius.card }}>
          <Row k={t('your-share', lang)} cents={preview.shares.get(me) ?? 0} />
          {others.map((m) => <Row key={m.id} k={trStored(m.name, lang)} cents={preview.shares.get(m.id) ?? 0} />)}
          <LtrText style="meta" color={color['ink-2']}>{preview.ratio}</LtrText>
        </View>
      )}
      {purchase && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{splitFixedNote(others.map((m) => trStored(m.name, lang)).join(', ') || 'Sara', lang)}</Txt>}
      {!purchase && mode === 'income' && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('by-income-uses-the-income-each-of-you-chose-to-s', lang)}</Txt>}
    </>
  );
}

function Row({ k, cents }: { k: string; cents: number }) {
  const { color } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
      <Txt style="meta" color={color['ink-2']} textStyle={{ flexShrink: 1 }}>{k}</Txt>
      <MoneyText cents={cents} size="m" />
    </View>
  );
}

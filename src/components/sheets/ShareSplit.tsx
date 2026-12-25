import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { LtrText } from '../primitives/LtrText';
import { FieldShell } from '../primitives/Field';
import { MemberPercents, partFits, PartnerPart, percentsOf } from '../PartnerPart';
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
import { fromYourDefault, partnerSees } from '@/i18n/compose';
import { shareOf, validateSplit, type SplitMode } from '@/engine/split';
import { log } from '@/lib/log';
import { t, trStored } from '@/i18n';

// prototype/parts/areas/plan-sheets.html Sheet/ShareSplit, -Custom and -Purchase: how one shared cost is divided, 50 / 50, by income or custom, with each side's amount;
// by income asks for my own income only (each member enters theirs on their phone). Custom with one partner is one field, their part (PartnerPart); with more members a percentage each.
// The Shared switch opens it (hooks/useSharedSwitch.ts), for a fixed cost (`cost`) or a payment (`purchase`). Bare, it is the prototype's Internet & TV.
export interface SplitCost {
  attachedId: number; label: string; amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly'; dueDay: number | null; dueMonth: number | null; categoryKey: string;
  /** The split already saved, when this edits one. */
  current?: { mode: SplitMode; percents?: Record<string, number>; since: string };
}
/** A payment of this phone: its split is frozen into shares when saved. */
export interface SplitPurchase {
  attachedId: number; label: string; amountCents: number; day: string; purchaseShareId: string;
  /** The bank debit this is a split of when it has no purchase row yet (attachedId 0): the row is made on Save. */
  current?: { mode: SplitMode; percents?: Record<string, number> };
  /** A payment to a person, or to somebody the app cannot tell is a shop: the others get "Payment", not the name. */
  person?: boolean;
}
const DEMO_PURCHASE: SplitPurchase = { attachedId: 0, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12', purchaseShareId: '0'.repeat(32) };
const MODES: SplitMode[] = ['equal', 'income', 'custom'];

/** The Custom frame: the prototype's Internet & TV, € 20,00 of it Sara's. */
export const ShareSplitCustom = () => <ShareSplit custom />;
/** The purchase frame: Albert Heijn, 12 Sep, € 67,42, 50 / 50. */
export const ShareSplitPurchase = ({ purchase, fromDefault }: { purchase?: SplitPurchase; fromDefault?: string }) => <ShareSplit purchase={purchase ?? DEMO_PURCHASE} fromDefault={fromDefault} />;
const DEMO_PART = (100 * 2000) / 5495;

/** `fromDefault`: the category whose default it was just shared by. */
export function ShareSplit({ cost, custom, purchase, fromDefault }: { cost?: SplitCost; custom?: boolean; purchase?: SplitPurchase; fromDefault?: string } = {}) {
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
  const [pct, setPct] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(current?.percents ?? {}).map(([id, p]) => [id, String(p)])));
  const members = setup?.members ?? [];
  const ids = members.map((m) => m.id);
  const others = members.filter((m) => m.id !== me);
  const partner = others.length === 1 ? others[0] : null;
  // The partner's part of a custom split; not touched: what was saved, else half.
  const [part, setPart] = useState<number | null | undefined>(custom ? DEMO_PART : undefined);
  const theirs = part !== undefined ? part : partner ? current?.percents?.[partner.id] ?? 50 : null;
  const percents = percentsOf(me, partner?.id ?? null, theirs, ids, pct);
  const valid = mode !== 'custom' || ((!partner || partFits(theirs)) && validateSplit({ mode, percents }, ids) === 'ok');

  const preview = useMemo(() => {
    if (!setup || !valid) return null;
    const incomes = Object.fromEntries(members.map((m) => [m.id, m.id === me ? effectiveIncome : m.splitIncomeCents]));
    const r = shareOf(amountCents, { mode, percents: mode === 'custom' ? percents : undefined }, ids, incomes, me);
    const total = amountCents || 1;
    const order = [me, ...ids.filter((id) => id !== me)];
    return { shares: r.shares, ratio: order.map((id) => Math.round((100 * (r.shares.get(id) ?? 0)) / total)).join(' / ') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setup, mode, effectiveIncome, pct, theirs, valid, amountCents]);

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
      });
      closeSheet();
      showToast(t('saved', lang));
    } catch (e) {
      log.warn('share: split save failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    } finally { saving.current = false; }
  }
  useSheetSticky(<Button label={t('save', lang)} variant="primary" disabled={!valid || !setup || save.isPending || (!demo && !cost && !purchase)} onPress={() => { void onSave(); }} />);

  const from = fromDefault ?? (bare && !custom ? 'Internet & TV' : undefined);
  // A part that was typed in euro is no round percentage: it opens in euro again.
  const inEuro = custom || (partner != null && Math.abs((current?.percents?.[partner.id] ?? 0) * 100 - Math.round((current?.percents?.[partner.id] ?? 0) * 100)) > 1e-6);
  return (
    <>
      <Txt style="title">{trStored(label, lang)}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
        <Txt style="meta" color={color['ink-2']}>{purchase ? `${formatDay(purchase.day, lang)} ·` : t(cost?.cadence ?? 'monthly', lang)}</Txt>
        <MoneyText cents={amountCents} size="meta" color={color['ink-2']} />
      </View>
      <View style={{ marginTop: 16 }}>
        <Segmented options={['50 / 50', t('by-income', lang), t('custom', lang)]} value={MODES.indexOf(mode)} onChange={(i) => setMode(MODES[i])} />
        {from && mode === (current?.mode ?? 'income') && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{fromYourDefault(from, lang)}</Txt>}
      </View>
      {mode === 'income' && setup && (
        <FieldShell label={t('your-income-for-splitting', lang)}>
          <AmountInput label={t('your-income-for-splitting', lang)} valueCents={myIncome} onChange={(c) => setIncome(c ?? undefined)} />
          <Txt style="small" color={color['ink-2']} textStyle={{ marginTop: 6, marginHorizontal: 4 }}>{t('per-month-you-enter-only-your-own-income-each-me', lang)}</Txt>
        </FieldShell>
      )}
      {mode === 'custom' && partner && <PartnerPart name={trStored(partner.name, lang)} amountCents={amountCents} percent={theirs} inEuro={inEuro} onChange={setPart} />}
      {mode === 'custom' && !partner && <MemberPercents me={me} members={members} texts={pct} percents={percents} valid={valid} onChange={(id, v) => setPct((p) => ({ ...p, [id]: v }))} />}
      {preview && (
        <View style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color.paper, borderRadius: radius.card }}>
          <Row k={t('your-share', lang)} cents={preview.shares.get(me) ?? 0} />
          {others.map((m) => <Row key={m.id} k={trStored(m.name, lang)} cents={preview.shares.get(m.id) ?? 0} />)}
          <LtrText style="meta" color={color['ink-2']}>{preview.ratio}</LtrText>
        </View>
      )}
      {purchase && others.length > 0 && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{partnerSees(purchase.person ? 'person' : 'shop', others.map((m) => trStored(m.name, lang)), lang)}</Txt>}
      {purchase && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4, marginHorizontal: 4 }}>{t('what-was-sent-cannot-be-called-back', lang)}</Txt>}
      {!purchase && mode === 'custom' && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('when-the-amount-changes-the-parts-change-with-it', lang)}</Txt>}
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

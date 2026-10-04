import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { Segmented } from '../Segmented';
import { SectionHeader } from '../SectionHeader';
import { List } from '../List';
import { KvRow } from '../KvRow';
import { MoneyText } from '../MoneyText';
import { AmountInput } from '../AmountInput';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t, tr, trStored } from '@/i18n';
import { dayOrdinal } from '@/i18n/compose';
import { parseDayOfMonth } from '@/lib/parseDay';
import { useActionToast } from '@/hooks/useActionToast';
import { useConfirmCandidate, useDismissCandidate } from '@/hooks/usePlanWrites';
import { formatDay } from '@/lib/dates';
import { log } from '@/lib/log';

const CADENCE_OPTIONS = ['monthly', 'quarterly', 'yearly'] as const;
const CADENCE_INDEX: Record<'monthly' | 'quarterly' | 'yearly', number> = { monthly: 0, quarterly: 1, yearly: 2 };
const CADENCES = ['monthly', 'quarterly', 'yearly'] as const;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_SEEN = [
  { date: '11 Sep', cents: 899 },
  { date: '11 Aug', cents: 899 },
  { date: '11 Jul', cents: 899 },
];

// prototype/parts/5-sheets.html:64-81 Sheet/CandidateEdit + 7-js.html:143 openCandidate() (the
// title/name fields both seed from the candidate's own name — see ConfirmCard.tsx's onEdit). Demo
// mode (and the visual gate's bare sheet): Confirm only closes and toasts. A real row (`kind` + `id`,
// Phase 2) is confirmed with the edited name, amount, cadence and day, or dismissed.
export function CandidateEdit({
  kind,
  id,
  confirmed = false,
  name: initialName = 'Disney+',
  amountCents: initialAmountCents = 899,
  cadence = 'monthly',
  day: initialDay = 11,
  categoryLabel = 'Abonnementen',
  categoryKey = CATEGORY_KEY.subscriptions,
  categoryId,
  seen = DEFAULT_SEEN,
}: {
  kind?: 'commitment' | 'income';
  id?: number;
  // Editing an already confirmed fixed cost (Vaste last → Bewerken): "Opslaan" / "Annuleren", never a dismiss.
  confirmed?: boolean;
  name?: string;
  amountCents?: number;
  cadence?: 'monthly' | 'quarterly' | 'yearly';
  day?: number;
  categoryLabel?: string;
  categoryKey?: string;
  // Set once the owner picked another category ("Wijzig"): Confirm stores it.
  categoryId?: number;
  seen?: { date: string; cents: number }[];
}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openSheet = useOverlay((s) => s.openSheet);
  const toastPlain = useOverlay((s) => s.showToast);
  // Without a real row (the bare sheet) nothing is stored: outside demo the toast says so.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const confirmMut = useConfirmCandidate();
  const dismissMut = useDismissCandidate();
  const real = !demo && kind != null && id != null;
  const [name, setName] = useState(trStored(initialName, lang));
  const [amountCents, setAmountCents] = useState<number | null>(initialAmountCents);
  const [frequency, setFrequency] = useState(CADENCE_INDEX[cadence]);
  const [day, setDay] = useState(dayOrdinal(initialDay, lang));

  async function run(p: Promise<unknown>, done: string) {
    try {
      await p;
      closeSheet();
      toastPlain(t(done, lang));
    } catch (e) {
      log.error('plan.candidate save failed', String(e));
      toastPlain(t('couldn-t-save-try-again', lang));
    }
  }
  async function onConfirm() {
    if (!real) { closeSheet(); return showToast(t('confirmed', lang)); }
    // Any digits ("15", "١٥", "۱۵", "the 15th"): src/lib/parseDay.ts.
    const patch = { label: name.trim() || initialName, amountCents: amountCents ?? initialAmountCents, cadence: CADENCES[frequency], day: parseDayOfMonth(day) ?? initialDay, ...(categoryId != null && { categoryId }) };
    await run(confirmMut.mutateAsync({ kind: kind!, id: id!, patch }), confirmed ? 'saved' : 'confirmed');
  }
  // "Wijzig": the category sheet's pick mode with the fixed-cost categories; a pick (or a dismiss) reopens this
  // sheet with what the owner typed so far (§5.10, §12 item 17).
  function pickCategory() {
    const current = { kind, id, confirmed, name, amountCents: amountCents ?? initialAmountCents, cadence: CADENCES[frequency], day: parseDayOfMonth(day) ?? initialDay, categoryLabel, categoryKey, categoryId, seen };
    openSheet('category-pick', {
      group: 'fixed',
      selectedKey: categoryKey,
      onSelect: (key: string | null, pickedId?: number, label?: string) => openSheet('candidate', key && label ? { ...current, categoryKey: key, categoryLabel: label, categoryId: pickedId } : current, true),
      onDismiss: () => openSheet('candidate', current, true),
    }, true);
  }
  async function onDismiss() {
    if (!real) return closeSheet();
    await run(dismissMut.mutateAsync({ kind: kind!, id: id! }), 'dismissed');
  }

  useSheetSticky(
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
      <View style={{ flex: 1 }}><Button label={t(real && confirmed ? 'save' : 'confirm', lang)} variant="primary" onPress={() => { void onConfirm(); }} /></View>
      <View style={{ flex: 1 }}><Button label={t(real && confirmed ? 'cancel' : 'dismiss', lang)} variant="secondary" onPress={real && confirmed ? closeSheet : () => { void onDismiss(); }} /></View>
    </View>,
  );

  return (
    <>
      <Txt style="title">{name}</Txt>
      <TextField label={t('name', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('amount', lang)}</Txt>
        <AmountInput valueCents={amountCents} onChange={setAmountCents} />
      </View>
      <FieldShell label={t('frequency', lang)}>
        <Segmented options={CADENCE_OPTIONS.map((id) => t(id, lang))} value={frequency} onChange={setFrequency} />
      </FieldShell>
      <TextField label={t('day', lang)} value={day} onChangeText={setDay} />
      <FieldShell label={t('category', lang)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Chip label={trStored(categoryLabel, lang)} />
          <Button label={t('change', lang)} variant="text" style={{ height: 28 }} onPress={pickCategory} />
        </View>
      </FieldShell>
      <SectionHeader title={t('seen', lang)} marginTop={24} />
      {/* 5-sheets.html:74-78: a bare `.list.t-meta` (no card, default `.kv{min-height:32px}`), unlike
          the income-sources "Gezien" card SeenList.tsx models — see that file's header comment. */}
      <List>
        {seen.map((r, i) => (
          <KvRow key={i} k={ISO_DAY.test(r.date) ? formatDay(r.date, lang) : tr(r.date, lang)} v={<MoneyText cents={r.cents} size="meta" />} />
        ))}
      </List>
    </>
  );
}

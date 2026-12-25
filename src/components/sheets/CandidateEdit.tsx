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
import { endDateText, parseDayOfMonth, parseEndDate, parseWholeNumber } from '@/lib/parseDay';
import { ContractFields, type ContractValue } from '../ContractFields';
import type { FixedType } from '@/engine/fixedContract';
import { useActionToast } from '@/hooks/useActionToast';
import { useDeleteCommitment, useSaveCommitment } from '@/hooks/usePlanWrites';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { formatDay, MONTH_ABBR } from '@/lib/dates';
import { log } from '@/lib/log';

const CADENCE_OPTIONS = ['monthly', 'quarterly', 'yearly'] as const;
const CADENCE_INDEX: Record<'monthly' | 'quarterly' | 'yearly', number> = { monthly: 0, quarterly: 1, yearly: 2 };
const CADENCES = ['monthly', 'quarterly', 'yearly'] as const;
const MONTHS_PER = { monthly: 1, quarterly: 3, yearly: 12 } as const;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_SEEN = [
  { date: '11 Sep', cents: 899 },
  { date: '11 Aug', cents: 899 },
  { date: '11 Jul', cents: 899 },
];

// prototype/parts/5-sheets.html:64-82 Sheet/CandidateEdit, now the fixed cost's add/edit sheet (auto-record: Save + Delete, no confirm).
// Demo mode (and the visual gate's bare sheet) shows the prototype's Disney+ and only closes and toasts. Outside demo a row
// (`id`) is edited and saved, and Delete asks first ("Delete this fixed cost?"); without an `id` it adds a new fixed cost.
export function CandidateEdit({
  id,
  name: initialName,
  amountCents: initialAmountCents,
  cadence: initialCadence,
  day: initialDay,
  month: initialMonth = null,
  reserveCents: initialReserve = null,
  reserveText: initialReserveText,
  categoryLabel: initialCategoryLabel,
  categoryKey: initialCategoryKey,
  categoryId,
  seen: initialSeen,
  type: initialType,
  provider: initialProvider,
  startDate: initialStart,
  endDate: initialEnd,
  noticeDays: initialNotice,
  notes: initialNotes,
  contract: initialContract,
}: {
  id?: number;
  name?: string;
  amountCents?: number;
  cadence?: 'monthly' | 'quarterly' | 'yearly';
  day?: number;
  month?: number | null;
  /** The owner's own amount set aside per month; null: calculated from the amount. */
  reserveCents?: number | null;
  // The set-aside field as typed, kept across the category picker (an empty one too).
  reserveText?: string;
  categoryLabel?: string;
  categoryKey?: string;
  // Set once the owner picked another category ("Wijzig"): Save stores it.
  categoryId?: number;
  seen?: { date: string; cents: number }[];
  // The optional contract facts (null = none).
  type?: FixedType | null;
  provider?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  noticeDays?: number | null;
  notes?: string | null;
  // The section as typed, kept across the category picker (an unreadable date stays as the owner typed it).
  contract?: ContractValue;
}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openSheet = useOverlay((s) => s.openSheet);
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const toastPlain = useOverlay((s) => s.showToast);
  // Without a real row (the bare sheet) nothing is stored: outside demo the toast says so.
  const showToast = useActionToast();
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const saveMut = useSaveCommitment();
  const deleteMut = useDeleteCommitment();
  // A new fixed cost (outside demo, no row): empty fields and the Other category; the demo's bare sheet shows the prototype's Disney+.
  const fresh = !demo && id == null;
  const dflt = demo || !fresh ? { name: 'Disney+', amountCents: 899 as number | null, cadence: 'monthly' as const, day: 11, categoryLabel: 'Abonnementen', categoryKey: CATEGORY_KEY.subscriptions, seen: DEFAULT_SEEN }
    : { name: '', amountCents: null as number | null, cadence: 'monthly' as const, day: null as number | null, categoryLabel: t('other', 'nl'), categoryKey: CATEGORY_KEY.other, seen: [] as { date: string; cents: number }[] };
  const name0 = initialName ?? dflt.name;
  const categoryLabel = initialCategoryLabel ?? dflt.categoryLabel;
  const categoryKey = initialCategoryKey ?? dflt.categoryKey;
  const seen = initialSeen ?? dflt.seen;
  const [name, setName] = useState(trStored(name0, lang));
  // The field shows a stored name in the app's language (a seeded one is a Dutch word). Left as it was shown, the stored one is saved: an edit of the amount
  // must not rename the cost, for a partner it is shared with too.
  const label = name === trStored(name0, lang) ? name0 : name;
  const [amountCents, setAmountCents] = useState<number | null>(initialAmountCents ?? dflt.amountCents);
  const [frequency, setFrequency] = useState(CADENCE_INDEX[initialCadence ?? dflt.cadence]);
  const [day, setDay] = useState((initialDay ?? dflt.day) != null ? dayOrdinal((initialDay ?? dflt.day)!, lang) : '');
  // A quarterly or yearly cost is due in one month: the one it has. A cost in the plan without one opens with none chosen, so Save cannot store a month nobody
  // knows (Clarity C6); a new cost starts on this month.
  const [month, setMonth] = useState<number | null>(initialMonth ?? (id != null ? null : Number(amsterdamDay(now).slice(5, 7))));
  // What is set aside per month. Empty: calculated from the amount; a typed 0 is an answer of its own (nothing is set aside, the cost counts in full when it is due).
  const [reserveCents, setReserveCents] = useState<number | null>(initialReserve);
  const [reserveText, setReserveText] = useState<string | undefined>(initialReserveText);
  const [reserveError, setReserveError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The demo's bare sheet shows the prototype's own contract values; a real row shows its own, a new one nothing.
  const [contract, setContract] = useState<ContractValue>(initialContract ?? (demo && id == null && initialName == null
    ? { type: null, provider: 'Eneco', start: tr('1 Mar 2025', lang), end: tr('1 Mar 2027', lang), notice: '30', notes: '' }
    : { type: initialType ?? null, provider: initialProvider ?? '', start: endDateText(initialStart ?? null), end: endDateText(initialEnd ?? null), notice: initialNotice != null ? String(initialNotice) : '', notes: initialNotes ?? '' }));
  const [contractError, setContractError] = useState<string | null>(null);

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
  async function onSave() {
    if (demo) { closeSheet(); return showToast(t('saved', lang)); }
    if (amountCents == null || amountCents <= 0) return setError(t('enter-an-amount', lang));
    const endIso = contract.end.trim() ? parseEndDate(contract.end) : null;
    const startIso = contract.start.trim() ? parseEndDate(contract.start) : null;
    if ((contract.end.trim() && !endIso) || (contract.start.trim() && !startIso)) return setContractError(t('enter-a-date-like-1-3-2027', lang));
    const cadence = CADENCES[frequency];
    const dueMonth = cadence === 'monthly' ? null : month;
    // Text that is no amount is not the same as an empty field.
    if (cadence !== 'monthly' && ((reserveCents == null && reserveText?.trim()) || (reserveCents ?? 0) < 0)) return setReserveError(t('enter-an-amount', lang));
    await run(saveMut.mutateAsync({ ...(id != null && { id }), label: label.trim() || name0 || t('fixed-costs', 'en'), amountCents, cadence, dueDay: parseDayOfMonth(day) ?? initialDay ?? null, dueMonth, reserveCents: cadence === 'monthly' ? null : reserveCents, categoryId, categoryKey, type: contract.type, provider: contract.provider.trim() || null, startDate: startIso, endDate: endIso, noticeDays: contract.notice.trim() ? parseWholeNumber(contract.notice) : null, notes: contract.notes.trim() || null }), 'saved');
  }
  // Delete asks first; the safe choice (Cancel) has the focus. The demo only closes and toasts.
  function onDelete() {
    openDialog('delete-fixed', {
      title: t('delete-this-fixed-cost', lang),
      body: t('it-is-removed-from-your-plan-and-kompas-will-not', lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        { label: t('delete', lang), variant: 'danger', onPress: () => { closeDialog(); if (demo) { closeSheet(); return showToast(t('fixed-cost-deleted', lang)); } void run(deleteMut.mutateAsync(id!), 'fixed-cost-deleted'); } },
      ],
    });
  }
  // "Wijzig": the category sheet's pick mode with the fixed-cost categories; a pick (or a dismiss) reopens this
  // sheet with what the owner typed so far (§5.10, §12 item 17).
  function pickCategory() {
    const current = { id, name: label, amountCents: amountCents ?? undefined, cadence: CADENCES[frequency], day: parseDayOfMonth(day) ?? initialDay, month, reserveCents, reserveText, categoryLabel, categoryKey, categoryId, seen, contract };
    openSheet('category-pick', {
      group: 'fixed',
      selectedKey: categoryKey,
      onSelect: (key: string | null, pickedId?: number, label?: string) => openSheet('candidate', key && label ? { ...current, categoryKey: key, categoryLabel: label, categoryId: pickedId } : current, true),
      onDismiss: () => openSheet('candidate', current, true),
    }, true);
  }

  useSheetSticky(
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16, alignItems: 'center' }}>
      <View style={{ flex: 1 }}><Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} /></View>
      {!fresh && <View style={{ flex: 1 }}><Button label={t('delete', lang)} variant="text" color={color.over} style={{ alignSelf: 'stretch' }} onPress={onDelete} /></View>}
    </View>,
  );

  return (
    <>
      <Txt style="title">{name || t('fixed-costs', lang)}</Txt>
      <TextField label={t('name', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('amount', lang)}</Txt>
        <AmountInput valueCents={amountCents} onChange={(c) => { setAmountCents(c); setError(null); }} />
        {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
      </View>
      <FieldShell label={t('frequency', lang)}>
        <Segmented options={CADENCE_OPTIONS.map((id) => t(id, lang))} value={frequency} onChange={setFrequency} />
      </FieldShell>
      {frequency > 0 && (
        <FieldShell label={t('month', lang)}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {MONTH_ABBR.map((m, i) => <Chip key={m} variant="filter" label={tr(m, lang)} pressed={month === i + 1} onPress={() => setMonth(i + 1)} />)}
          </View>
        </FieldShell>
      )}
      <TextField label={t('day', lang)} value={day} onChangeText={setDay} />
      {frequency > 0 && (
        <FieldShell label={t('set-aside-per-month', lang)}>
          <AmountInput label={t('set-aside-per-month', lang)} valueCents={reserveCents} initialText={reserveText} placeholderCents={Math.round((amountCents ?? 0) / MONTHS_PER[CADENCES[frequency]])}
            onChange={(c, text) => { setReserveCents(c); setReserveText(text); setReserveError(null); }} />
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('calculated-automatically-adjust-if-you-like', lang)}</Txt>
          {reserveError ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{reserveError}</Txt> : null}
        </FieldShell>
      )}
      <FieldShell label={t('category', lang)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Chip label={trStored(categoryLabel, lang)} />
          <Button label={t('change', lang)} variant="text" style={{ height: 28 }} onPress={pickCategory} />
        </View>
      </FieldShell>
      <ContractFields value={contract} onChange={(v) => { setContract(v); setContractError(null); }} error={contractError} />
      {seen.length > 0 && <SectionHeader title={t('seen', lang)} marginTop={24} />}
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

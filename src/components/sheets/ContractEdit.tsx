import { useState, useRef } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t, tr } from '@/i18n';
import { labelIdOf } from '@/i18n/keyIds';
import { contractReminderLine } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { latinDigits, parseWholeNumber } from '@/lib/parseDay';
import { noticeDeadline, type ContractKind } from '@/engine/contracts';
import { useActionToast } from '@/hooks/useActionToast';
import { useFixed } from '@/hooks/useFixed';
import { useDeleteContract, useSaveContract } from '@/hooks/usePlanWrites';

const KIND_OPTIONS = ['energie', 'zorg', 'telefoon', 'internet', 'verzekering', 'anders'] as const; // not a category key

// The contract the sheet edits (Plan → Contracten's row); absent for a new one.
export interface ContractEditRow { id: number; kind: string; provider: string; commitmentId: number | null; endDate: string | null; noticeDays: number }

// ponytail: a typed date instead of a native picker (no DateTimePicker in the app). "1-3-2027", "1 mrt 2027",
// "1 march 2027" or "2027-03-01" → '2027-03-01'; an impossible date → null.
const MONTH_PREFIX: Record<string, number> = { jan: 1, feb: 2, maa: 3, mrt: 3, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12 };
export function parseEndDate(text: string): string | null {
  const s = latinDigits(text).trim().toLowerCase(); // "١-٣-٢٠٢٧" reads as 1-3-2027
  let parts: [number, number, number] | null = null; // y, m, d
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const numeric = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  const named = /^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/.exec(s);
  if (iso) parts = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (numeric) parts = [Number(numeric[3]), Number(numeric[2]), Number(numeric[1])];
  else if (named && MONTH_PREFIX[named[2].slice(0, 3)]) parts = [Number(named[3]), MONTH_PREFIX[named[2].slice(0, 3)], Number(named[1])];
  if (!parts) return null;
  const [y, m, d] = parts;
  if (m < 1 || m > 12 || d < 1 || d > new Date(y, m, 0).getDate()) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const endDateText = (iso: string | null) => (iso ? `${Number(iso.slice(8, 10))}-${Number(iso.slice(5, 7))}-${iso.slice(0, 4)}` : '');

// prototype/parts/5b-extra-sheets.html:94-105 Sheet/ContractEdit. Demo mode: no props (Cash/Wish/Check's
// own zero-prop precedent), and saving stores nothing. Outside demo (Phase 6a, F24) it stores the contract,
// links a fixed cost for its amount and, from a valid end date, shows when the two reminders come.
// `prefill`: a new contract from Plan → Contracts → Suggested (kind, provider, the fixed cost); the end date is the owner's.
export function ContractEdit({ edit, prefill }: { edit?: ContractEditRow; prefill?: Pick<ContractEditRow, 'kind' | 'provider' | 'commitmentId'> } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const save = useSaveContract();
  const remove = useDeleteContract();
  const { data: fixed } = useFixed();
  const init = edit ?? prefill;
  const [kind, setKind] = useState(Math.max(0, KIND_OPTIONS.indexOf((init?.kind ?? 'energie') as ContractKind))); // not a category key
  const [provider, setProvider] = useState(init?.provider ?? (demo ? 'Eneco' : ''));
  const [endDate, setEndDate] = useState(edit ? endDateText(edit.endDate) : demo && !prefill ? tr('1 Mar 2027', lang) : '');
  const [noticeDays, setNoticeDays] = useState(edit ? String(edit.noticeDays) : '30');
  const [commitmentId, setCommitmentId] = useState<number | null>(init?.commitmentId ?? null);
  const [error, setError] = useState<string | null>(null);

  const parsedEnd = parseEndDate(endDate);
  const notice = parseWholeNumber(noticeDays) ?? 0; // any digits ("30", "٣٠"): src/lib/parseDay.ts
  const fixedRows = fixed?.groups.flatMap((g) => g.rows) ?? [];

  const saving = useRef(false); // a second tap while the first save runs does nothing (the sheet stays open until it is stored)
  async function onSave() {
    if (demo) { closeSheet(); return showToast(t('saved', lang)); }
    const name = provider.trim();
    if (!name) return setError(t('enter-a-provider', lang));
    if (endDate.trim() && !parsedEnd) return setError(t('enter-a-date-like-1-3-2027', lang));
    const k = KIND_OPTIONS[kind];
    if (saving.current) return;
    saving.current = true;
    try {
      // The label is stored as before English first (ruling T3: stored data stays Dutch-compatible): the kind's Dutch label and
      // the provider, in every language; screens show it in theirs (trStored: 'Energie · Eneco' → 'Energy · Eneco').
      await save.mutateAsync({ ...(edit && { id: edit.id }), label: `${t(labelIdOf(k), 'nl')} · ${name}`, kind: k, provider: name, commitmentId, endDate: parsedEnd, noticeDays: notice });
      closeSheet();
      toast(t('saved', lang));
    } catch (e) {
      log.error('plan.contract save failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    } finally {
      saving.current = false;
    }
  }

  // Delete asks first ("Delete this contract?", Cancel has the focus); the demo only closes and toasts.
  function onDelete() {
    openDialog('delete-contract', {
      title: t('delete-this-contract', lang),
      body: t('it-is-removed-and-its-reminders-stop-kompas-will', lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        {
          label: t('delete', lang), variant: 'danger',
          onPress: async () => {
            closeDialog();
            if (demo) { closeSheet(); return showToast(t('contract-deleted', lang)); }
            try {
              await remove.mutateAsync(edit!.id);
              closeSheet();
              toast(t('contract-deleted', lang));
            } catch (e) {
              log.error('plan.contract remove failed', String(e));
              toast(t('couldn-t-save-try-again', lang));
            }
          },
        },
      ],
    });
  }

  useSheetSticky(
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16, alignItems: 'center' }}>
      <View style={{ flex: 1 }}><Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} /></View>
      {(demo || edit) && <View style={{ flex: 1 }}><Button label={t('delete', lang)} variant="text" color={color.over} style={{ alignSelf: 'stretch' }} onPress={onDelete} /></View>}
    </View>,
  );

  return (
    <>
      <Txt style="title">{demo ? t('energy-eneco', lang) : t('contract', lang)}</Txt>
      <FieldShell label={t('kind', lang)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {KIND_OPTIONS.map((id, i) => (
            <Chip key={id} label={t(labelIdOf(id), lang)} variant="filter" pressed={kind === i} onPress={() => setKind(i)} />
          ))}
        </View>
      </FieldShell>
      <TextField testID="contract-provider" label={t('provider', lang)} value={provider} onChangeText={(v) => { setProvider(v); setError(null); }} />
      <TextField testID="contract-end" label={t('end-date', lang)} value={endDate} onChangeText={(v) => { setEndDate(v); setError(null); }} />
      <TextField testID="contract-notice" label={t('notice-period-days', lang)} value={noticeDays} onChangeText={setNoticeDays} />
      {demo ? (
        <>
          <FieldShell label={t('linked-fixed-cost', lang)}>
            <Chip label={t('energy-eneco-eur-145', lang)} variant="category" categoryKey="potjes" />
          </FieldShell>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
            {t('alert-14-days-before-the-notice-deadline-30-jan-', lang)}
          </Txt>
        </>
      ) : (
        <>
          {fixedRows.length > 0 && (
            <FieldShell label={t('linked-fixed-cost', lang)}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {fixedRows.map((r) => (
                  <Chip key={r.id} label={`${r.label} ${formatCents(r.amountCents, { lang, whole: true })}`} variant="filter" pressed={commitmentId === r.id} onPress={() => setCommitmentId(commitmentId === r.id ? null : r.id)} />
                ))}
              </View>
            </FieldShell>
          )}
          {parsedEnd && (
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>
              {contractReminderLine(formatDay(noticeDeadline(parsedEnd, notice), 'en'), lang)}
            </Txt>
          )}
          {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 12 }}>{error}</Txt> : null}
        </>
      )}
    </>
  );
}

import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { TextField, FieldShell } from './primitives/Field';
import { Chip } from './Chip';
import { SectionHeader } from './SectionHeader';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { typeLabelId } from '@/i18n/fixedTypes';
import { contractReminderLine } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';
import { parseEndDate, parseWholeNumber } from '@/lib/parseDay';
import { DEFAULT_NOTICE_DAYS, FIXED_TYPES, noticeDeadline, type FixedType } from '@/engine/fixedContract';

export interface ContractValue { type: FixedType | null; provider: string; start: string; end: string; notice: string; notes: string }

// prototype: ContractSection (Sheet/CandidateEdit) — the optional contract facts of a fixed cost; every field may stay empty.
export function ContractFields({ value, onChange, error }: { value: ContractValue; onChange: (v: ContractValue) => void; error: string | null }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const set = (patch: Partial<ContractValue>) => onChange({ ...value, ...patch });
  const end = parseEndDate(value.end);
  return (
    <>
      <SectionHeader title={t('contract-details-optional', lang)} marginTop={24} />
      <FieldShell label={t('type', lang)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {FIXED_TYPES.map((k) => <Chip key={k} label={t(typeLabelId(k), lang)} variant="filter" pressed={value.type === k} onPress={() => set({ type: value.type === k ? null : k })} />)}
        </View>
      </FieldShell>
      <TextField testID="contract-provider" label={t('provider', lang)} value={value.provider} onChangeText={(v) => set({ provider: v })} />
      <TextField testID="contract-start" label={t('start-date', lang)} value={value.start} onChangeText={(v) => set({ start: v })} />
      <TextField testID="contract-end" label={t('end-date', lang)} placeholder={t('no-end-date', lang)} value={value.end} onChangeText={(v) => set({ end: v })} />
      <TextField testID="contract-notice" label={t('notice-period-days', lang)} keyboardType="numeric" value={value.notice} onChangeText={(v) => set({ notice: v })} />
      <TextField testID="contract-notes" label={t('notes', lang)} value={value.notes} onChangeText={(v) => set({ notes: v })} />
      {end && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{contractReminderLine(formatDay(noticeDeadline(end, parseWholeNumber(value.notice) ?? DEFAULT_NOTICE_DAYS), 'en'), lang)}</Txt>}
      {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 12 }}>{error}</Txt> : null}
    </>
  );
}

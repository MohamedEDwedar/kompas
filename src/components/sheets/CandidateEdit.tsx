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
import { t, tr } from '@/i18n';
import { dayOrdinal } from '@/i18n/compose';
import { useActionToast } from '@/hooks/useActionToast';

const CADENCE_OPTIONS = ['maandelijks', 'per-kwartaal', 'jaarlijks'] as const;
const CADENCE_INDEX: Record<'monthly' | 'quarterly' | 'yearly', number> = { monthly: 0, quarterly: 1, yearly: 2 };
const DEFAULT_SEEN = [
  { date: '11 sep', cents: 899 },
  { date: '11 aug', cents: 899 },
  { date: '11 jul', cents: 899 },
];

// prototype/parts/5-sheets.html:64-81 Sheet/CandidateEdit + 7-js.html:143 openCandidate() (the
// title/name fields both seed from the candidate's own name — see ConfirmCard.tsx's onEdit). Demo
// mode: Confirm only closes the sheet and toasts (no persistence yet, same as every Task 8/9 sheet).
export function CandidateEdit({
  name: initialName = 'Disney+',
  amountCents: initialAmountCents = 899,
  cadence = 'monthly',
  day: initialDay = 11,
  categoryLabel = 'Abonnementen',
  categoryKey = 'abonnementen',
  seen = DEFAULT_SEEN,
}: {
  name?: string;
  amountCents?: number;
  cadence?: 'monthly' | 'quarterly' | 'yearly';
  day?: number;
  categoryLabel?: string;
  categoryKey?: string;
  seen?: { date: string; cents: number }[];
}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const { closeSheet, openSheet } = useOverlay();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const [name, setName] = useState(tr(initialName, lang));
  const [amountCents, setAmountCents] = useState<number | null>(initialAmountCents);
  const [frequency, setFrequency] = useState(CADENCE_INDEX[cadence]);
  const [day, setDay] = useState(dayOrdinal(initialDay, lang));

  useSheetSticky(
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
      <View style={{ flex: 1 }}><Button label={t('bevestigen', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('bevestigd', lang)); }} /></View>
      <View style={{ flex: 1 }}><Button label={t('negeren', lang)} variant="secondary" onPress={closeSheet} /></View>
    </View>,
  );

  return (
    <>
      <Txt style="title">{name}</Txt>
      <TextField label={t('naam', lang)} value={name} onChangeText={setName} />
      <View style={{ marginTop: 16 }}>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('bedrag', lang)}</Txt>
        <AmountInput valueCents={amountCents} onChange={setAmountCents} />
      </View>
      <FieldShell label={t('frequentie', lang)}>
        <Segmented options={CADENCE_OPTIONS.map((id) => t(id, lang))} value={frequency} onChange={setFrequency} />
      </FieldShell>
      <TextField label={t('dag', lang)} value={day} onChangeText={setDay} />
      <FieldShell label={t('categorie', lang)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Chip label={tr(categoryLabel, lang)} />
          <Button label={t('wijzig', lang)} variant="text" style={{ height: 28 }} onPress={() => openSheet('category')} />
        </View>
      </FieldShell>
      <SectionHeader title={t('gezien', lang)} marginTop={24} />
      {/* 5-sheets.html:74-78: a bare `.list.t-meta` (no card, default `.kv{min-height:32px}`), unlike
          the income-sources "Gezien" card SeenList.tsx models — see that file's header comment. */}
      <List>
        {seen.map((r, i) => (
          <KvRow key={i} k={tr(r.date, lang)} v={<MoneyText cents={r.cents} size="meta" />} />
        ))}
      </List>
    </>
  );
}

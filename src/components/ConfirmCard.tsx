import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Avatar } from './Avatar';
import { Chip } from './Chip';
import { Button } from './Button';
import { MoneyText } from './MoneyText';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useSession } from '@/state/session';
import { t, tr } from '@/i18n';

export interface CandidateModel {
  id: number;
  name: string;
  initials: string;
  categoryKey: string;
  categoryLabel: string;
  amountCents: number;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  cadenceLabel: string;
  seenLabel: string;
  sure: boolean;
  day: number;
  seen: { date: string; cents: number }[];
}

// prototype/parts/1-head.html:252-260 `.confirm` + `.confirm .head/.meta/.actions`; prototype/parts/
// 7-js.html:129 candCard() (the ".chips"/"hoge zekerheid" row). `gone` is the dismiss transition
// (`.confirm.gone{opacity:0;max-height:0;padding-top:0;padding-bottom:0;margin-top:0}` over
// `--dur-row`) — a later task wires the actual removal, this component only renders the collapsed state.
export function ConfirmCard({ c, onConfirm, onDismiss, onEdit, gone }: {
  c: CandidateModel;
  onConfirm: () => void;
  onDismiss: () => void;
  onEdit: () => void;
  gone?: boolean;
}) {
  const lang = useSession((s) => s.lang);
  const { color, radius, shadow } = useTheme();
  return (
    <View
      style={[
        { backgroundColor: color.sheet, borderRadius: radius.card, paddingTop: 14, paddingBottom: 14, paddingHorizontal: 16, marginTop: 12, overflow: 'hidden' },
        boxShadow(shadow.card),
        gone && { opacity: 0, maxHeight: 0, paddingTop: 0, paddingBottom: 0, marginTop: 0 },
      ]}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
        <Press onPress={onEdit} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
          <Avatar initials={c.initials} categoryKey={c.categoryKey} />
          <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{tr(c.name, lang)}</Txt>
        </Press>
        <MoneyText cents={c.amountCents} size="m" />
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2, paddingInlineStart: 52 }}>
        {`${tr(c.categoryLabel, lang)} · ${tr(c.seenLabel, lang)}`}
      </Txt>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, paddingInlineStart: 52, flexWrap: 'wrap' }}>
        <Chip label={tr(c.categoryLabel, lang)} variant="category" categoryKey={c.categoryKey} sm />
        {c.sure && <Chip label={t('hoge-zekerheid', lang)} variant="status" status="fine" sm />}
      </View>
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 12, alignItems: 'center' }}>
        <Button label={t('bevestigen', lang)} variant="primary" small onPress={onConfirm} />
        <Button label={t('negeren', lang)} variant="text" small onPress={onDismiss} />
      </View>
    </View>
  );
}

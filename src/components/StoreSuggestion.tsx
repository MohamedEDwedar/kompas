import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Button } from './Button';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { t } from '@/i18n';

// prototype/parts/4b-extra-screens.html Screen/StoreDetail `.confirm[data-component=StoreSuggestion]` (the `.confirm`
// shell of ConfirmCard and SenderCard): the AI's "same shop?" question in the 0.50–0.80 band, with Yes / No. The
// owner's answer is kept for good (stores spec §2.5.1). Plan → Contracts → Suggested uses the same card with its own
// labels (Add / Not a contract) and a meta line (`.confirm .meta`).
export function StoreSuggestion({ question, meta, yes, no, onAnswer }: { question: string; meta?: string; yes?: string; no?: string; onAnswer: (same: boolean) => void }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View testID="store-suggestion" style={[{ backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: 14, paddingHorizontal: 16, marginTop: 12, overflow: 'hidden' }, boxShadow(shadow.card)]}>
      <Txt weight="500">{question}</Txt>
      {!!meta && <Txt color={color['ink-2']} textStyle={{ fontSize: 14, lineHeight: 20, marginTop: 2 }}>{meta}</Txt>}
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 12, alignItems: 'center' }}>
        <Button label={yes ?? t('yes')} variant="primary" small onPress={() => onAnswer(true)} />
        <Button label={no ?? t('no')} variant="text" small onPress={() => onAnswer(false)} />
      </View>
    </View>
  );
}

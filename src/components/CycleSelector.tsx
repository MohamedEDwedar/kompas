import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { IconButton } from './IconButton';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { t } from '@/i18n';

// kompas-ui-spec.md §4 CycleSelector (24 Sep 2026): a 44 px pill (sheet, shadow.card) with two 32 px round
// paper buttons and the cycle label between them. chev-l/chev-r keep pointing the same physical way in
// every language (previous/next in time, not a spatial "back"), so no RTL mirroring.
export function CycleSelector({ label, onPrev, onNext }: { label: string; onPrev: () => void; onNext: () => void }) {
  const { color, shadow } = useTheme();
  return (
    <View testID="cycle-selector" style={[{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 44, marginTop: 4, paddingHorizontal: 6, borderRadius: 22, backgroundColor: color.sheet }, boxShadow(shadow.card)]}>
      <IconButton name="chev-l" onPress={onPrev} label={t('vorige-periode')} round />
      <Txt weight="500" textStyle={{ fontSize: 14, lineHeight: 20 }}>{label}</Txt>
      <IconButton name="chev-r" onPress={onNext} label={t('volgende-periode')} round />
    </View>
  );
}

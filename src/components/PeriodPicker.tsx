import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype PeriodPicker (kompas-ui-spec.md §4): a 44 px pill (sheet, shadow.card) with two 32 px round paper
// buttons and the period between them, which opens Sheet/Period. Arabic mirrors the arrows (1-head.html
// `.phone[dir="rtl"] .cycle .icon-btn svg`): the earlier period's button is at the right and points right.
export function PeriodPicker({ label, note, canPrev, canNext, onPrev, onNext, onOpen }: {
  label: string; note?: string | null; canPrev: boolean; canNext: boolean; onPrev: () => void; onNext: () => void; onOpen: () => void;
}) {
  const { color, shadow } = useTheme();
  const rtl = useSession((s) => s.lang) === 'ar';
  return (
    <View>
      <View testID="period-picker" style={[{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 44, marginTop: 4, paddingHorizontal: 6, borderRadius: 22, backgroundColor: color.sheet }, boxShadow(shadow.card)]}>
        <IconButton name={rtl ? 'chev-r' : 'chev-l'} onPress={onPrev} disabled={!canPrev} label={t('previous-period')} round />
        <Press onPress={onOpen} accessibilityLabel={`${t('choose-a-period')} ${label}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, paddingHorizontal: 8 }}>
          <Txt weight="500" textStyle={{ fontSize: 14, lineHeight: 20 }}>{label}</Txt>
          <Icon name="chev-d" size={16} color={color['ink-3']} />
        </Press>
        <IconButton name={rtl ? 'chev-l' : 'chev-r'} onPress={onNext} disabled={!canNext} label={t('next-period')} round />
      </View>
      {note ? <Txt style="meta" color={color['ink-2']} textStyle={{ textAlign: 'center', marginTop: 6 }}>{note}</Txt> : null}
    </View>
  );
}

import { useContext, type ReactNode } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { useTheme } from '@/lib/theme';
import { ListSeparatorContext } from './List';

// A card row with a tick on the chosen option (`.lang-list .row` / `.pick-list .row`): Language, Backup → Keep history.
export const PickRow = Object.assign(function PickRow({ title, sub, selected, onPress, testID, ltrSub }: { title: ReactNode; sub?: string; selected: boolean; onPress: () => void; testID: string; ltrSub?: boolean }) {
  const { color, size } = useTheme();
  // Its own `.list > * + *` border (List.tsx ownsSeparator): a two-line row grows by that 1px, as in the prototype.
  const separator = useContext(ListSeparatorContext);
  return (
    <Press testID={testID} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size.row, paddingVertical: 10, width: '100%' }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {title}
        {!!sub && (ltrSub ? <LtrText style="meta" color={color['ink-2']} textStyle={{ marginTop: 2, alignSelf: 'flex-start' }}>{sub}</LtrText> : <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{sub}</Txt>)}
      </View>
      <View style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}>{selected && <Icon name="check" size={20} color={color.brand} strokeWidth={2.5} />}</View>
    </Press>
  );
}, { ownsSeparator: true as const });

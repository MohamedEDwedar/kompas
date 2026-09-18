import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { color as palette } from '@theme';

export function IconButton({ name, onPress, count, label }: { name: IconName; onPress: () => void; count?: number; label: string }) {
  const { color, shadow } = useTheme();
  const [s1] = shadow.card;
  return (
    <Press
      onPress={onPress}
      accessibilityLabel={label}
      style={{
        width: 40,
        height: 40,
        borderRadius: 12,
        backgroundColor: color.sheet,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: s1.color,
        shadowOffset: { width: s1.x, height: s1.y },
        shadowOpacity: 1,
        shadowRadius: s1.blur,
        elevation: 2,
      }}
    >
      <Icon name={name} size={20} color={color['ink-2']} />
      {typeof count === 'number' && count > 0 && (
        <View
          testID="icon-button-count"
          style={{
            position: 'absolute',
            top: -4,
            end: -4,
            minWidth: 18,
            height: 18,
            paddingHorizontal: 5,
            borderRadius: 9,
            backgroundColor: color.over,
            borderWidth: 2,
            borderColor: color.paper,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* Badge text is always white on the always-red over colour, like Avatar's income label. */}
          <Txt style="small" weight="600" color={palette.light['on-brand']} textStyle={{ fontSize: 11, lineHeight: 18 }}>{count}</Txt>
        </View>
      )}
    </Press>
  );
}

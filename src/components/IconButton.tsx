import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme, tint } from '@/lib/theme';
import { color as palette } from '@theme';

// prototype/parts/1-head.html `.icon-btn`: 40 × 40, radius 13, sheet fill with a rule hairline (no shadow
// since the 24 Sep 2026 redesign). `glass` is `.screen.sky .icon-btn` — on the Today sky: white 14 % fill,
// white 22 % hairline, white icon. `round` is CycleSelector's 32 px paper button (no hairline).
export function IconButton({ name, onPress, count, label, glass, round }: { name: IconName; onPress: () => void; count?: number; label: string; glass?: boolean; round?: boolean }) {
  const { color } = useTheme();
  const white = palette.light['on-brand'];
  return (
    <Press
      onPress={onPress}
      accessibilityLabel={label}
      style={{
        width: round ? 32 : 40,
        height: round ? 32 : 40,
        borderRadius: round ? 16 : 13,
        backgroundColor: glass ? tint(white, 0.14) : round ? color.paper : color.sheet,
        borderWidth: round ? 0 : 1,
        borderColor: glass ? tint(white, 0.22) : color.rule,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={name} color={glass ? white : color['ink-2']} />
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
            borderColor: glass ? color['hero-1'] : color.paper,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* Badge text is always white on the always-red over colour, like Avatar's income label. */}
          <Txt style="small" weight="600" color={white} textStyle={{ fontSize: 11, lineHeight: 18 }}>{count}</Txt>
        </View>
      )}
    </Press>
  );
}

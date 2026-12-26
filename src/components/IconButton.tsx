import type { Ref } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme, tint } from '@/lib/theme';
import { color as palette } from '@theme';
import { formatCount } from '@/lib/money';
import { useSession } from '@/state/session';

// prototype/parts/1-head.html `.icon-btn`: 40 × 40, radius 13, sheet fill with a rule hairline (no shadow
// since the 24 Sep 2026 redesign). `glass` is `.screen.sky .icon-btn` — on the Today sky: white 14 % fill,
// white 22 % hairline, white icon. `round` is PeriodPicker's 32 px paper button (no hairline).
type ViewRef = Ref<View>;

// `ref`: the menu button hands itself to the drawer, which gives it the screen reader's focus back on close.
// `hitSlop`: grows the touch target past the drawn box (the 40 px menu button to 44 px, spec 2026-09-27 §2.1).
export function IconButton({ name, onPress, count, label, glass, round, ref, hitSlop, testID, disabled }: { disabled?: boolean; testID?: string; name: IconName; onPress: () => void; count?: number; label: string; glass?: boolean; round?: boolean; ref?: ViewRef; hitSlop?: number }) {
  const { color } = useTheme();
  const white = palette.light['on-brand'];
  return (
    <Press
      ref={ref}
      testID={testID}
      hitSlop={hitSlop ?? (round ? 8 : 4)} // the drawn 32 / 40 px reach the 48 px target
      onPress={onPress}
      disabled={disabled}
      accessibilityState={disabled ? { disabled: true } : undefined}
      accessibilityRole="button"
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
        ...(disabled && { opacity: 0.35 }), // `.cycle .icon-btn:disabled`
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
          {/* The dot does not grow with large text: `allowFontScaling` too, for Android scales the line height without it, and the number then falls out of the dot. */}
          {/* Badge text is always white on the always-red over colour, like Avatar's income label. */}
          <Txt allowFontScaling={false} maxFontSizeMultiplier={1} style="small" weight="600" color={white} textStyle={{ fontSize: 11, lineHeight: 18 }}>{formatCount(Number(count), { lang: useSession.getState().lang })}</Txt>
        </View>
      )}
    </Press>
  );
}

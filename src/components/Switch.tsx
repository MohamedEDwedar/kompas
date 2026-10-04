import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useDur } from '@/lib/motion';
import { color as palette } from '@theme';

// CSS's default `transition-timing-function: ease` (the prototype's .switch transitions name none).
const CSS_EASE = Easing.bezier(0.25, 0.1, 0.25, 1);

// The track and knob alone (`.switch`), animated on a change: Switch's row wraps it, and a list row that carries its own
// switch (Sheet/ShareTypes) uses it directly.
export function SwitchTrack({ value }: { value: boolean }) {
  const { color, shadow } = useTheme();
  const knob = palette.light['on-brand']; // prototype .switch::after is literally white in both themes
  // 1-head.html:285-287: the track's background and the knob's inset-inline-start (3 -> 21) both
  // transition over --dur-row; the knob carries --shadow-knob.
  const duration = useDur('row');
  const target = value ? 1 : 0;
  const on = useRef(new Animated.Value(target)).current;
  // Animate only a real change: a mount (or a duration change) already sits at its target, so running
  // a 180 ms JS timing to the same value would only burn frames on switch-heavy Settings screens.
  const shown = useRef(target);
  useEffect(() => {
    if (shown.current === target) return;
    shown.current = target;
    const anim = Animated.timing(on, { toValue: target, duration, easing: CSS_EASE, useNativeDriver: false });
    anim.start();
    return () => anim.stop();
  }, [on, target, duration]);
  return (
    <Animated.View testID="switch-track" style={{ width: 44, height: 26, borderRadius: 13, backgroundColor: on.interpolate({ inputRange: [0, 1], outputRange: [color.rule, color.brand] }) }}>
      <Animated.View testID="switch-knob" style={{ position: 'absolute', top: 3, start: on.interpolate({ inputRange: [0, 1], outputRange: [3, 21] }), width: 20, height: 20, borderRadius: 10, backgroundColor: knob, ...boxShadow(shadow.knob) }} />
    </Animated.View>
  );
}

// `sub` is `string | ReactNode` (loosened from `string`, review fix on task-7 5cc0607) so a caller can
// force it LTR — Telegram's "/check, /wish, /cash, /review" command list (same UBA leading-neutral bug
// as the bot handle, see StatusCard.tsx) needs `<LtrText>`. A plain string still renders through this
// component's own meta/ink-2 styling exactly as before; a ReactNode is rendered as-is, so the caller
// supplies its own matching text style (see Telegram.tsx).
// labelStyle: the label's text style — body by default; 'meta' where the prototype's `.toggle` wraps its
// label in `.t-meta` (5-sheets.html:111, CategoryPicker's sticky "Ook toepassen op …").
// disabled: 1-head.html `.toggle[aria-disabled="true"]{opacity:.5;pointer-events:none}` (Settings → AI's mail check
// without a key) — dimmed, announced as disabled, and presses do nothing.
export function Switch({ value, onChange, label, sub, labelStyle = 'body', disabled }: { value: boolean; onChange: (v: boolean) => void; label: string; sub?: ReactNode; labelStyle?: 'body' | 'meta'; disabled?: boolean }) {
  const { color } = useTheme();
  return (
    <Press
      onPress={() => onChange(!value)}
      disabled={disabled}
      style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, width: '100%', ...(disabled && { opacity: 0.5 }) }}
      accessibilityRole="switch"
      accessibilityState={disabled ? { checked: value, disabled: true } : { checked: value }}
      accessibilityLabel={label}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt style={labelStyle}>{label}</Txt>
        {sub && (typeof sub === 'string' ? <Txt style="meta" color={color['ink-2']}>{sub}</Txt> : sub)}
      </View>
      <SwitchTrack value={value} />
    </Press>
  );
}

import { useEffect, useRef } from 'react';
import { AccessibilityInfo, findNodeHandle, Platform, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Button } from './Button';
import { useTheme } from '@/lib/theme';

export function Dialog({ title, body, actions }: { title: string; body: string; actions: { label: string; variant: 'secondary' | 'primary' | 'danger'; onPress: () => void; autofocus?: boolean }[] }) {
  const { color, radius, shadow } = useTheme();
  const [s1, s2] = shadow.card;
  const focusRef = useRef<View>(null);
  useEffect(() => {
    if (!actions.some((a) => a.autofocus)) return;
    // ponytail: focuses the wrapper around the safe choice, not the button itself (Button
    // doesn't forward a ref) — good enough for screen-reader placement; wrap Button in
    // forwardRef if this needs to focus the pressable itself.
    const tag = findNodeHandle(focusRef.current);
    if (tag != null) AccessibilityInfo.setAccessibilityFocus(tag);
  }, [actions]);
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, justifyContent: 'center', paddingHorizontal: 24 }}>
      <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: color.scrim }} />
      <View
        accessibilityRole="alert"
        accessibilityViewIsModal
        style={{
          backgroundColor: color.sheet,
          borderRadius: radius.card,
          paddingTop: 20, paddingHorizontal: 20, paddingBottom: 16,
          ...(Platform.OS === 'web'
            ? { boxShadow: `${s1.x}px ${s1.y}px ${s1.blur}px ${s1.spread}px ${s1.color}, ${s2.x}px ${s2.y}px ${s2.blur}px ${s2.spread}px ${s2.color}` }
            : { shadowColor: s1.color, shadowOffset: { width: s1.x, height: s1.y }, shadowOpacity: 1, shadowRadius: s1.blur, elevation: 6 }),
        }}
      >
        <Txt style="section">{title}</Txt>
        <Txt color={color['ink-2']} textStyle={{ fontSize: 15, lineHeight: 20, marginTop: 8 }}>{body}</Txt>
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
          {actions.map((a) => (
            <View key={a.label} ref={a.autofocus ? focusRef : undefined} accessible style={{ flex: 1 }}>
              <Button label={a.label} variant={a.variant} onPress={a.onPress} style={{ height: 44 }} />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

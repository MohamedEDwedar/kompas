import { useEffect, useRef, type ReactNode } from 'react';
import { AccessibilityInfo, findNodeHandle, Platform, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Button } from './Button';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

export function Dialog({ title, body, actions, children }: { title: string; body: string; actions: { label: string; variant: 'secondary' | 'primary' | 'danger' | 'text'; onPress: () => void; autofocus?: boolean }[]; children?: ReactNode }) {
  const { color, radius, shadow } = useTheme();
  const focusRef = useRef<View>(null);
  useEffect(() => {
    // findNodeHandle throws unconditionally on web ("not supported... use the ref property
    // instead" — react-native-web forwards refs straight to the DOM node, which has no
    // AccessibilityInfo.setAccessibilityFocus equivalent); this dialog is the first real
    // openDialog() call site in the app (Task 9's delete-receipt), which is what surfaced it.
    // ponytail: native-only for now, still best-effort (see below) — a web screen-reader
    // focus story can follow if this needs it.
    if (Platform.OS === 'web' || !actions.some((a) => a.autofocus)) return;
    // focuses the wrapper around the safe choice, not the button itself (Button doesn't
    // forward a ref) — good enough for screen-reader placement; wrap Button in forwardRef
    // if this needs to focus the pressable itself.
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
          ...boxShadow(shadow.card),
        }}
      >
        <Txt style="section">{title}</Txt>
        {body ? <Txt color={color['ink-2']} textStyle={{ fontSize: 15, lineHeight: 20, marginTop: 8 }}>{body}</Txt> : null}
        {children}
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
          {actions.map((a) => (
            <View key={a.label} ref={a.autofocus ? focusRef : undefined} accessible style={{ flex: 1 }}>
              {/* `.btn-row .btn{flex:1}`: a text button fills its half too. */}
              <Button label={a.label} variant={a.variant} onPress={a.onPress} style={{ height: 44, ...(a.variant === 'text' && { alignSelf: 'stretch', width: '100%' }) }} />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

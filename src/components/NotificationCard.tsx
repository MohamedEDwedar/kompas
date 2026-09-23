import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// prototype/parts/4-insights-settings.html:275-283 `.notif` (design-only preview card) + CSS
// prototype/parts/1-head.html:411-416 `.notif`/`.notif .app`/`.notif .ttl`/`.notif .bd`/`.notif .act`.
export function NotificationCard({ app, title, body, action }: { app: string; title: string; body: string; action?: string }) {
  const { color, radius, shadow } = useTheme();
  return (
    <View style={[{ backgroundColor: color.sheet, borderRadius: radius.card, paddingVertical: 12, paddingHorizontal: 14, marginTop: 12 }, boxShadow(shadow.card)]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <LinearGradient colors={[color['hero-1'], color['hero-2']]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 16, height: 16, borderRadius: 5 }} />
        <Txt style="small" color={color['ink-2']}>{app}</Txt>
      </View>
      <Txt style="body" weight="600" textStyle={{ marginTop: 2 }}>{title}</Txt>
      <Txt style="meta" color={color['ink-2']}>{body}</Txt>
      {action && <Txt style="meta" weight="600" color={color.brand} textStyle={{ marginTop: 6 }}>{action}</Txt>}
    </View>
  );
}

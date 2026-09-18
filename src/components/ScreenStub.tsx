import { View, Text } from 'react-native';
import { useSession } from '@/state/session';
import { useTheme } from '@/lib/theme';
export function ScreenStub({ id }: { id: string }) {
  const state = useSession((s) => s.state);
  const { color, text } = useTheme();
  return (
    <View testID={`screen-${id}`} style={{ flex: 1, padding: 20, backgroundColor: color.paper }}>
      <Text style={{ ...text.title, color: color.ink }}>{id}</Text>
      <Text style={{ ...text.meta, color: color['ink-2'] }}>{state ?? ''}</Text>
    </View>
  );
}

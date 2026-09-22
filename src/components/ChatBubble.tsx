import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Txt } from './primitives/Txt';
import { Chip } from './Chip';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { color as palette } from '@theme';

// prototype/parts/1-head.html:399-402 `.chat`/`.bubble`. `align-self: flex-end`/`flex-start` mirror on
// their own under the app's `direction: rtl` (AppProviders' Shell) since flexbox's cross-axis start/end
// follow the container's direction; only the corner radius needs an explicit swap (border-radius has no
// writing-mode awareness), which is what the prototype's own RTL override rule (:132-133) does by hand —
// `borderBottomEndRadius`/`borderBottomStartRadius` do the same here without a separate RTL branch.
export function ChatBubble({ from, text, chip }: { from: 'me' | 'ai'; text: string; chip?: string }) {
  const { color, shadow } = useTheme();

  if (from === 'me') {
    return (
      <LinearGradient
        colors={[color.brand, color['brand-deep']]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ alignSelf: 'flex-end', maxWidth: '85%', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 16, borderBottomEndRadius: 4 }}
      >
        <Txt color={palette.light['on-brand']}>{text}</Txt>
      </LinearGradient>
    );
  }
  return (
    <View style={[{ alignSelf: 'flex-start', maxWidth: '85%', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 16, borderBottomStartRadius: 4, backgroundColor: color.sheet }, boxShadow(shadow.card)]}>
      {chip && <Chip sm label={chip} />}
      <Txt textStyle={chip ? { marginTop: 8 } : undefined}>{text}</Txt>
    </View>
  );
}

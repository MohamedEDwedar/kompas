import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { formatNumber } from '@/lib/format';
import { useSession } from '@/state/session';

// prototype/parts/1-head.html `.howto` (data-component="HowToSteps"): an ordered list, 16/24 ink body text, 10px apart,
// the number in brand at 600 weight hanging 22px before the text (padding-inline-start, so it mirrors in Arabic); more at a large
// text size, or the full stop goes to a line of its own.
export function HowToSteps({ steps }: { steps: string[] }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  return (
    <View style={{ gap: 10 }}>
      {steps.map((s, i) => (
        <View key={i} style={{ flexDirection: 'row' }}>
          <Txt color={color.brand} weight="600" textStyle={{ minWidth: 22, paddingEnd: 4 }}>{`${formatNumber(i + 1, { lang })}.`}</Txt>
          <Txt textStyle={{ flex: 1 }}>{s}</Txt>
        </View>
      ))}
    </View>
  );
}

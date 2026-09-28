import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Card } from './Card';
import { KvRow } from './KvRow';
import { ProgressBar } from './charts/ProgressBar';
import { useTheme } from '@/lib/theme';
import { formatCents } from '@/lib/money';
import { useSession } from '@/state/session';

// prototype/parts/4-insights-settings.html:19 `data-component="OnlineShare"`: a `.kv` row
// (bold whole-euro amount + caption | percentage), a `.progress` bar, then the breakdown line.
export function OnlineShare({ cents, caption, pctLabel, fraction, color: c, breakdown }: { cents: number; caption: string; pctLabel: string; fraction: number; color: string; breakdown: string }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  return (
    <Card style={{ paddingVertical: 12 }}>
      <KvRow bold={formatCents(cents, { lang, whole: true })} k={caption} v={<Txt style="meta" color={color['ink-2']}>{pctLabel}</Txt>} />
      <View style={{ marginTop: 10 }}>
        <ProgressBar fraction={fraction} color={c} height={10} />
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 6 }}>{breakdown}</Txt>
    </Card>
  );
}

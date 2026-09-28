import { View } from 'react-native';
import { Card } from '../Card';
import { Txt } from '../primitives/Txt';
import { LtrText } from '../primitives/LtrText';
import { ProgressBar } from './ProgressBar';
import { useTheme } from '@/lib/theme';
import { formatPercent } from '@/lib/money';
import { useSession } from '@/state/session';

// prototype/parts/4c-extra-screens.html:7-10 (Screen/InsightsGroceries .card[data-component=CoverageBar]):
// a Card (padding 12/16, not the Card default 4/16) holding a kv row (title / bold pct + label),
// a category-coloured ProgressBar and an ink-2 note. `title`, `valueLabel` (the text after the
// bold "N %") and `note` are already-localized, same presentational contract as the rest of this
// folder.
export function CoverageBar({ title, pct, color, note, valueLabel }: { title: string; pct: number; color: string; note: string; valueLabel: string }) {
  const { color: c } = useTheme();
  return (
    <Card padded={false} style={{ paddingVertical: 12, paddingHorizontal: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
        <Txt style="meta" color={c['ink-2']}>{title}</Txt>
        <Txt style="meta">
          <LtrText style="meta" weight="600">{formatPercent(pct, { lang: useSession.getState().lang })}</LtrText>
          {` ${valueLabel}`}
        </Txt>
      </View>
      <ProgressBar fraction={pct / 100} color={color} />
      <Txt style="meta" color={c['ink-2']} textStyle={{ marginTop: 6 }}>{note}</Txt>
    </Card>
  );
}

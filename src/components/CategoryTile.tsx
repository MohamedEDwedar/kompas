import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { Chip } from './Chip';
import { Card } from './Card';
import { CompassRing } from './CompassRing';
import { useTheme, categoryColor, statusColor } from '@/lib/theme';
import { isBigText } from '@/lib/bigText';
import { tr, trStored } from '@/i18n';
import { paceWord, rulerLabel } from '@/i18n/compose';
import { formatCents, formatPercent } from '@/lib/money';
import { useSession } from '@/state/session';

// kompas-ui-spec.md §4 CategoryTile (24 Sep 2026): a card with a 56 px CompassRing (fill = spent ÷ limit
// in the category colour, the status colour when tight/over, the ink pace needle at `elapsed`) and the
// status chip beside it, the category name and "€ 312 van € 480" in the display face.
export function CategoryTile({ categoryKey, label, spentCents, limitCents, status, elapsed, onPress }: { categoryKey: string; label: string; spentCents: number; limitCents: number; status: 'fine' | 'tight' | 'over'; elapsed: number; onPress?: () => void }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const pct = limitCents > 0 ? spentCents / limitCents : 0;
  const ringColor = status === 'fine' ? categoryColor(categoryKey) : statusColor(status).fg;
  const chip = status === 'over' ? formatCents(spentCents - limitCents, { lang, sign: 'plus', whole: true }) : paceWord(status);
  return (
    <Press onPress={onPress} accessibilityLabel={rulerLabel(label, Math.round(spentCents / 100), Math.round(limitCents / 100), status)} style={{ flex: 1, minWidth: 0 }}>
      <Card padded={false} testID="category-tile" style={{ flex: 1, padding: 14, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <CompassRing fraction={pct} color={ringColor} size={56} stroke={6} tick={elapsed}>
            <LtrText maxFontSizeMultiplier={1.2} weight="600" textStyle={{ fontSize: 12, lineHeight: 14 }}>{formatPercent(pct * 100, { lang })}</LtrText>
          </CompassRing>
          <Chip variant="status" status={status} sm label={chip} />
        </View>
        <Txt weight="500" textStyle={{ fontSize: 15, lineHeight: 20, marginTop: 2 }} numberOfLines={1}>{trStored(label)}</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', ...(isBigText() && { flexWrap: 'wrap' as const }) }}>
          <LtrText style="figure" textStyle={{ fontSize: 21, lineHeight: 26 }}>{formatCents(spentCents, { lang, whole: true })}</LtrText>
          <Txt color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 26 }}>{` ${tr(`of ${formatCents(limitCents, { lang, whole: true })}`)}`}</Txt>
        </View>
      </Card>
    </Press>
  );
}

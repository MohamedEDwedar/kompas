import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { MoneyText } from './MoneyText';
import { Press } from './primitives/Pressable';
import { useTheme, categoryColor, statusColor, tint } from '@/lib/theme';
import { tr } from '@/i18n';
import { formatCents } from '@/lib/money';

// Dutch source; tr() looks it up via i18n/patterns.json rule /^(.+), (\d+) van (\d+) euro, (.+)$/
const STATUS_WORD: Record<'fine' | 'tight' | 'over', string> = { fine: 'op schema', tight: 'voor op schema', over: 'over' };

export function PaceRuler({ categoryKey, label, spentCents, limitCents, status, elapsed, compact, onPress }: { categoryKey: string; label: string; spentCents: number; limitCents: number; status: 'fine' | 'tight' | 'over'; elapsed: number; compact?: boolean; onPress?: () => void }) {
  const { color } = useTheme();
  const cat = categoryColor(categoryKey);
  const pct = status === 'over' ? 100 : Math.min(100, (spentCents / limitCents) * 100);
  const fill = status === 'fine' ? cat : statusColor(status).fg;
  const track = status === 'over' ? statusColor('over').bg : tint(cat, 0.14);
  const spentEuros = Math.round(spentCents / 100);
  const limitEuros = Math.round(limitCents / 100);
  const a11yLabel = tr(`${label}, ${spentEuros} van ${limitEuros} euro, ${STATUS_WORD[status]}`);
  return (
    <Press onPress={onPress} style={{ paddingVertical: 10 }} accessibilityLabel={a11yLabel}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        {!compact && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: cat }} />
            <Txt weight="500">{label}</Txt>
          </View>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', direction: 'ltr' }}>
          <MoneyText cents={spentCents} size="meta" whole color={color.ink} />
          <Txt style="meta" color={color['ink-2']}>{` ${tr(`van ${formatCents(limitCents, { whole: true })}`)}`}</Txt>
          {status === 'over' && (
            <View testID="ruler-over" style={{ marginStart: 6, backgroundColor: statusColor('over').bg, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 }}>
              <Txt style="small" weight="600" color={statusColor('over').fg} textStyle={{ fontSize: 13, lineHeight: 18 }}>{`+ ${formatCents(spentCents - limitCents, { whole: true })}`}</Txt>
            </View>
          )}
        </View>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: track, marginTop: 8 }}>
        <View testID="ruler-fill" style={{ position: 'absolute', start: 0, top: 0, bottom: 0, width: `${pct}%`, borderRadius: 4, backgroundColor: fill }} />
        {/* `left` (not `start`) on purpose: the track mirrors as a whole in RTL, so the elapsed fraction is measured from the visual start regardless of writing direction. */}
        <View testID="ruler-tick" style={{ position: 'absolute', top: -4, bottom: -4, width: 2, borderRadius: 1, backgroundColor: color.ink, left: `${(elapsed * 100).toFixed(1)}%` as `${number}%` }} />
      </View>
    </Press>
  );
}

import { View } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';
import { Txt } from './primitives/Txt';
import { MoneyText } from './MoneyText';
import { Press } from './primitives/Pressable';
import { useTheme, categoryColor, statusColor, tint } from '@/lib/theme';
import { tr, trStored } from '@/i18n';
import { rulerLabel } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useSession } from '@/state/session';

export function PaceRuler({ categoryKey, label, spentCents, limitCents, status, elapsed, compact, onPress }: { categoryKey: string; label: string; spentCents: number; limitCents: number; status: 'fine' | 'tight' | 'over'; elapsed: number; compact?: boolean; onPress?: () => void }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const cat = categoryColor(categoryKey);
  const pct = status === 'over' ? 100 : Math.min(100, (spentCents / limitCents) * 100);
  const fill = status === 'fine' ? cat : statusColor(status).fg;
  const track = status === 'over' ? statusColor('over').bg : tint(cat, 0.14);
  const spentEuros = Math.round(spentCents / 100);
  const limitEuros = Math.round(limitCents / 100);
  const a11yLabel = rulerLabel(label, spentEuros, limitEuros, status);
  return (
    <Press onPress={onPress} style={{ paddingVertical: 12 }} accessibilityLabel={a11yLabel}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        {!compact && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: cat }} />
            <Txt weight="500">{trStored(label)}</Txt>
          </View>
        )}
        {/* prototype/parts/7-js.html:88 renders spent, "van X" and the over-badge as one plain text
            run with no forced ltr wrapper (unlike `.t-amount`'s own isolate rule) — in RTL that run
            mirrors as a whole via the ambient page direction while each MoneyText/LtrText amount
            inside it still isolates its own digits. Forcing `direction:'ltr'` here (as this used to)
            pinned the whole cluster to the wrong (LTR) reading order in Arabic. */}
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <MoneyText cents={spentCents} size="meta" whole color={color.ink} />
          <Txt style="meta" color={color['ink-2']}>{` ${tr(`of ${formatCents(limitCents, { lang, whole: true })}`)}`}</Txt>
          {status === 'over' && (
            <View testID="ruler-over" style={{ marginStart: 6, backgroundColor: statusColor('over').bg, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 }}>
              <Txt style="small" weight="600" color={statusColor('over').fg} textStyle={{ fontSize: 13, lineHeight: 18 }}>{formatCents(spentCents - limitCents, { lang, sign: 'plus', whole: true })}</Txt>
            </View>
          )}
        </View>
      </View>
      <View style={{ height: 10, borderRadius: 5, backgroundColor: track, marginTop: 8 }}>
        <View testID="ruler-fill" style={{ position: 'absolute', start: 0, top: 0, bottom: 0, width: `${pct}%`, borderRadius: 5, backgroundColor: fill }} />
        {/* The pace needle (kompas-ui-spec.md §4 PaceRuler, 24 Sep 2026): the logo's diamond, 9 × 18, centred on
            the elapsed fraction. `start` + a half-width negative marginStart centres it in both directions
            (the prototype's translateX(∓50%) per direction). */}
        <View testID="ruler-tick" style={{ position: 'absolute', top: -4, width: 9, height: 18, start: `${(elapsed * 100).toFixed(1)}%` as `${number}%`, marginStart: -4.5 }}>
          <Svg width={9} height={18} viewBox="0 0 9 18"><Polygon points="4.5,0 9,9 4.5,18 0,9" fill={color.ink} /></Svg>
        </View>
      </View>
    </Press>
  );
}

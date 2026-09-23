import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { MoneyText } from './MoneyText';
import { Press } from './primitives/Pressable';
import { useTheme, categoryColor, statusColor, tint } from '@/lib/theme';
import { tr, dirOf } from '@/i18n';
import { useSession } from '@/state/session';
import { rulerLabel } from '@/i18n/compose';
import { formatCents } from '@/lib/money';

export function PaceRuler({ categoryKey, label, spentCents, limitCents, status, elapsed, compact, onPress }: { categoryKey: string; label: string; spentCents: number; limitCents: number; status: 'fine' | 'tight' | 'over'; elapsed: number; compact?: boolean; onPress?: () => void }) {
  const { color } = useTheme();
  const rtl = dirOf(useSession((s) => s.lang)) === 'rtl';
  const cat = categoryColor(categoryKey);
  const pct = status === 'over' ? 100 : Math.min(100, (spentCents / limitCents) * 100);
  const fill = status === 'fine' ? cat : statusColor(status).fg;
  const track = status === 'over' ? statusColor('over').bg : tint(cat, 0.14);
  const spentEuros = Math.round(spentCents / 100);
  const limitEuros = Math.round(limitCents / 100);
  const a11yLabel = rulerLabel(label, spentEuros, limitEuros, status);
  return (
    <Press onPress={onPress} style={{ paddingVertical: 10 }} accessibilityLabel={a11yLabel}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        {!compact && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: cat }} />
            <Txt weight="500">{tr(label)}</Txt>
          </View>
        )}
        {/* prototype/parts/7-js.html:88 renders spent, "van X" and the over-badge as one plain text
            run with no forced ltr wrapper (unlike `.t-amount`'s own isolate rule) — in RTL that run
            mirrors as a whole via the ambient page direction while each MoneyText/LtrText amount
            inside it still isolates its own digits. Forcing `direction:'ltr'` here (as this used to)
            pinned the whole cluster to the wrong (LTR) reading order in Arabic. */}
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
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
        {/* prototype/parts/7-js.html:91 `inset-inline-start:<tick>%` + 1-head.html:128 `.phone[dir="rtl"] .ruler .tick
            {transform:translateX(100%)}`: measured from the inline start, and in RTL shifted one tick width (2px)
            toward the end. RN transforms never mirror, so the +2 is the same physical shift as the CSS. */}
        <View testID="ruler-tick" style={{ position: 'absolute', top: -4, bottom: -4, width: 2, borderRadius: 1, backgroundColor: color.ink, start: `${(elapsed * 100).toFixed(1)}%` as `${number}%`, ...(rtl && { transform: [{ translateX: 2 }] }) }} />
      </View>
    </Press>
  );
}

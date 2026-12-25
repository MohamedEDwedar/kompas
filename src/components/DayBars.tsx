import { PixelRatio, View } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';
import { Txt } from './primitives/Txt';
import { Card } from './Card';
import { MoneyText } from './MoneyText';
import { isBigText } from '@/lib/bigText';
import { useTheme, tint } from '@/lib/theme';
import { t } from '@/i18n';
import { perDay } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useSession } from '@/state/session';

// The label takes about this part of the width at the normal text size. Where today is under it, it stands at the start of the line instead (K-14).
const LABEL_SHARE = 0.28;

// kompas-ui-spec.md §4 DayBars (24 Sep 2026): one bar per cycle day — brand 42 %, today solid brand,
// days above the daily allowance in `tight`, zero days and the days still to come as 3 px rule stubs —
// under a dashed brand allowance line with its label, a brand needle over today, and an axis of
// cycle start · "vandaag" (under today) · cycle end. Heights scale to max(values, allowance × 1.15).
export function DayBarsChart({ valuesCents, days, allowanceCents, startLabel, todayLabel, endLabel }: { valuesCents: number[]; days: number; allowanceCents?: number; startLabel: string; todayLabel: string; endLabel: string }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const mx = Math.max(1, ...valuesCents, allowanceCents ? allowanceCents * 1.15 : 0);
  const today = valuesCents.length - 1;
  const at = (valuesCents.length - 0.5) / days;
  const x = `${(at * 100).toFixed(1)}%` as `${number}%`;
  const side = at > 1 - LABEL_SHARE * PixelRatio.getFontScale() ? { start: 0 } : { end: 0 };
  return (
    <View>
      <View style={{ marginTop: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 72 }}>
          {Array.from({ length: days }, (_, i) => {
            const v = valuesCents[i];
            const stub = v === undefined || v === 0;
            const bg = stub ? color.rule : allowanceCents && v > allowanceCents ? color.tight : i === today ? color.brand : tint(color.brand, 0.42);
            return <View key={i} testID="day-bar" style={{ flex: 1, height: stub ? 3 : (`${Math.max(4, (v / mx) * 100)}%` as `${number}%`), backgroundColor: bg, borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />;
          })}
        </View>
        <View testID="day-needle" pointerEvents="none" style={{ position: 'absolute', top: -6, start: x, marginStart: -4.5, width: 9, height: 13 }}>
          <Svg width={9} height={13} viewBox="0 0 9 13"><Polygon points="4.5,0 9,6.5 4.5,13 0,6.5" fill={color.brand} /></Svg>
        </View>
        {allowanceCents ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: `${((allowanceCents / mx) * 100).toFixed(1)}%` as `${number}%`, borderTopWidth: 2, borderStyle: 'dashed', borderTopColor: color.brand, opacity: 0.75 }}>
            <View testID="allowance-label" style={{ position: 'absolute', ...side, top: -20, backgroundColor: color['brand-soft'], paddingHorizontal: 7, paddingVertical: 1, borderRadius: 8 }}>
              <Txt weight="500" color={color.brand} textStyle={{ fontSize: 11, lineHeight: 14 }}>{perDay(formatCents(allowanceCents, { lang, whole: true }))}</Txt>
            </View>
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6, borderTopWidth: 1, borderTopColor: color.rule, paddingTop: 6 }}>
        <Txt color={color['ink-2']} textStyle={{ fontSize: 12, lineHeight: 16 }}>{startLabel}</Txt>
        <Txt color={color['ink-2']} textStyle={{ fontSize: 12, lineHeight: 16 }}>{endLabel}</Txt>
        <View pointerEvents="none" style={{ position: 'absolute', top: 6, start: x, width: 80, marginStart: -40, alignItems: 'center' }}>
          <Txt weight="500" color={color.brand} textStyle={{ fontSize: 12, lineHeight: 16 }}>{todayLabel}</Txt>
        </View>
      </View>
    </View>
  );
}

// The head the DayBars card and PeriodBar share: kicker, period total, the per-day average on the right.
export function SpendHead({ totalCents, averageLabel }: { totalCents: number; averageLabel: string }) {
  const { color } = useTheme();
  const big = isBigText(); // the average on a line of its own
  return (
    <View style={{ flexDirection: big ? 'column' : 'row', justifyContent: 'space-between', alignItems: big ? 'flex-start' : 'baseline', gap: big ? 0 : 12 }}>
      <View>
        <Txt style="kicker" color={color['ink-2']}>{t('spending-this-period')}</Txt>
        <MoneyText cents={totalCents} size="figure" color={color.ink} />
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={big ? undefined : { textAlign: 'right' }}>{averageLabel}</Txt>
    </View>
  );
}

export function DayBars(p: { valuesCents: number[]; days: number; allowanceCents?: number; startLabel: string; todayLabel: string; endLabel: string; totalCents: number; averageLabel: string }) {
  return (
    <Card padded={false} testID="day-bars" style={{ paddingTop: 14, paddingHorizontal: 16, paddingBottom: 12, marginTop: 10 }}>
      <SpendHead totalCents={p.totalCents} averageLabel={p.averageLabel} />
      <DayBarsChart {...p} />
    </Card>
  );
}

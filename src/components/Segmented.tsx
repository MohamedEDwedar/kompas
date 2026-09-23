import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

export function Segmented({ options, value, onChange }: { options: string[]; value: number; onChange: (i: number) => void }) {
  const { color, radius, shadow } = useTheme();
  const selectedShadow = boxShadow(shadow.card);
  return (
    <View style={{ flexDirection: 'row', backgroundColor: color.paper, borderRadius: radius.button, padding: 3 }}>
      {options.map((opt, i) => {
        const selected = i === value;
        return (
          <Press key={opt} onPress={() => onChange(i)} style={{ flex: 1 }} accessibilityRole="button" accessibilityState={{ selected }}>
            {/* prototype/parts/1-head.html:286-288 `.seg button{height:36px}` — a fixed height, not a
                min-height: a label too wide for its flex:1 share (e.g. "Anders (OpenAI-compatible)",
                controller ruling P) wraps onto extra lines but the PILL stays 36px — the overflow lines
                spill past it uncontained rather than growing the row (confirmed against the reference,
                design/reference/en/sh-provider.png: `Model`/API-key sit at the same y regardless of how
                many lines a button's label wrapped to). A fixed `height` (not `minHeight`) reproduces
                that for THIS row's own flex siblings — task-6 fix round 1 investigation found react-
                native-web's ScrollView still measures its scrollable content by each wrapped label's own
                (overflowing) ink extent rather than the pill's declared height, the way a browser's
                `overflow-y:auto` container does for CSS text overflow — so the sheet as a whole still
                lands a few px taller than the reference (an engine limitation, not a missed style), which
                is why `sh-provider` stays `planned` rather than `done` (task-6 fix-round-1 report). */}
            <View style={[{ height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? color.sheet : 'transparent' }, selected && selectedShadow]}>
              <Txt weight={selected ? '600' : '400'} color={selected ? color.brand : color['ink-2']} textStyle={{ fontSize: 14, lineHeight: 20, textAlign: 'center' }}>{opt}</Txt>
            </View>
          </Press>
        );
      })}
    </View>
  );
}

import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { tint } from '@/lib/theme';
import { formatCents } from '@/lib/money';
import { useSession } from '@/state/session';

// kompas-ui-spec.md §4 MiniBars (24 Sep 2026): inside a chat answer, up to five rows of name (92 px) ·
// bar (category colour on its 16 % track) · amount, every bar scaled to the largest.
export function MiniBars({ rows }: { rows: { label: string; cents: number; color: string }[] }) {
  const lang = useSession((s) => s.lang);
  const max = Math.max(1, ...rows.map((r) => r.cents));
  return (
    <View testID="mini-bars" style={{ gap: 8, marginTop: 12 }}>
      {rows.map((r) => (
        <View key={r.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Txt numberOfLines={1} textStyle={{ width: 92, fontSize: 14, lineHeight: 20 }}>{r.label}</Txt>
          <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: tint(r.color, 0.16) }}>
            <View testID="mini-bar-fill" style={{ position: 'absolute', start: 0, top: 0, bottom: 0, borderRadius: 5, backgroundColor: r.color, width: `${Math.round((r.cents / max) * 100)}%` }} />
          </View>
          <LtrText weight="600" textStyle={{ fontSize: 14, lineHeight: 20 }}>{formatCents(r.cents, { lang, whole: true })}</LtrText>
        </View>
      ))}
    </View>
  );
}

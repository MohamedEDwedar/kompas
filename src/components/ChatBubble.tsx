import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { Brand } from './Brand';
import { Card } from './Card';
import { Icon } from './Icon';
import { MiniBars } from './MiniBars';
import { StackBar } from './charts/StackBar';
import { useTheme, categoryColor } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { formatCents } from '@/lib/money';
import { color as palette } from '@theme';
import type { ChatAnswer } from '@/hooks/useChat';
import { useSession } from '@/state/session';

type StackItem = { key: string; label: string; cents: number; color: string };

// kompas-ui-spec.md §4 ChatBubble (24 Sep 2026), prototype 1-head.html `.bubble`: the question is a
// brand-gradient bubble at the end (radius 20, the end-end corner 6); the answer sits beside the 28 px Kompas
// mark with no bubble — a figure card (amount 32/36, meta, chart), the text, where it was looked up, and
// follow-up pills. Corner and alignment follow the writing direction on their own (end/start keys).
export function ChatBubble(p: { from: 'me'; text: string } | { from: 'ai'; answer: ChatAnswer; stackItems: StackItem[]; onFollowup: (f: ChatAnswer['followups'][number]) => void }) {
  const { color, radius, shadow } = useTheme();
  const lang = useSession((s) => s.lang);

  if (p.from === 'me') {
    return (
      <LinearGradient
        colors={[color.brand, color['brand-deep']]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[{ alignSelf: 'flex-end', maxWidth: '84%', paddingVertical: 11, paddingHorizontal: 16, borderRadius: 20, borderBottomEndRadius: 6 }, boxShadow(shadow.button)]}
      >
        <Txt color={palette.light['on-brand']} textStyle={{ fontSize: 15, lineHeight: 22 }}>{p.text}</Txt>
      </LinearGradient>
    );
  }
  const a = p.answer;
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <View style={{ marginTop: 2 }}><Brand size={28} shadow={false} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        {a.figureCents != null && (
          <Card padded={false} testID="answer-fig" style={{ paddingVertical: 12, paddingHorizontal: 16, gap: 2, borderRadius: radius.card }}>
            <View style={{ alignItems: 'flex-start', direction: 'ltr' }}>
              <LtrText style="amount-l" textStyle={{ fontSize: 32, lineHeight: 36 }}>{formatCents(a.figureCents, { lang, whole: !a.figureExact })}</LtrText>
            </View>
            <Txt color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{a.meta}</Txt>
            {a.chart?.kind === 'stack'
              ? <StackBar items={p.stackItems} marginTop={10} />
              : a.chart && <MiniBars rows={a.chart.rows.map((r) => ({ label: r.label, cents: r.cents, color: categoryColor(r.colorKey) }))} />}
          </Card>
        )}
        {/* Screen/Chat-Live: a model answer starts with its prose (2 px, level with the mark); a question in
            progress shows "Kompas zoekt het op…" in ink-3. */}
        <Txt testID={a.pending ? 'answer-pending' : undefined} color={a.pending ? color['ink-3'] : undefined} textStyle={{ marginTop: a.figureCents != null ? 10 : 2, fontSize: 16, lineHeight: 24 }}>{a.text}</Txt>
        {a.source !== '' && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
          <Icon name="search" size={14} color={color['ink-3']} />
          <Txt weight="500" color={color['ink-3']} textStyle={{ fontSize: 12, lineHeight: 16 }}>{a.source}</Txt>
        </View>}
        {a.followups.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {a.followups.map((f) => (
              <Press key={f.label} onPress={() => p.onFollowup(f)} style={{ height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: color['brand-soft'], justifyContent: 'center' }}>
                <Txt weight="500" color={color.brand} textStyle={{ fontSize: 13, lineHeight: 18 }}>{f.label}</Txt>
              </Press>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

import { useWindowDimensions, View } from 'react-native';
import { Button } from './Button';
import { Card } from './Card';
import { Tile } from './Tile';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';

export interface Answer { label: string; onPress: () => void }
/** One question with its answers, under the balance on Plan → Shared: what happened, what follows, two answers beside each other and sometimes a third under them, and a note. */
export function AskCard({ title, lines, answers: [first, second], third, note, marginTop, testID }: { title: string; lines: string[]; answers: [Answer, Answer]; third?: Answer; note?: string; marginTop: number; testID: string }) {
  const { color } = useTheme();
  const stacked = useWindowDimensions().fontScale > 1.3; // two answers beside each other do not fit then
  const button = (a: Answer, variant: 'primary' | 'secondary') => <View style={stacked ? undefined : { flex: 1 }}><Button label={a.label} variant={variant} height={44} fontSize={14} padding={12} onPress={a.onPress} /></View>;
  return (
    <Card testID={testID} padded={false} style={{ marginTop, paddingVertical: 14, paddingHorizontal: 16 }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Tile icon="check" color={color.brand} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="500">{title}</Txt>
          {lines.map((l) => <Txt key={l} style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{l}</Txt>)}
        </View>
      </View>
      <View style={{ flexDirection: stacked ? 'column' : 'row', gap: 12, marginTop: 12 }}>
        {button(first, 'primary')}
        {button(second, 'secondary')}
      </View>
      {third && <Button label={third.label} variant="text" height={44} fontSize={14} style={{ alignSelf: 'center', marginTop: 4 }} onPress={third.onPress} />}
      {note && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 10 }}>{note}</Txt>}
    </Card>
  );
}

import { Platform, Text } from 'react-native';
import { Card } from './Card';
import { useTheme } from '@/lib/theme';

// prototype/parts/4c-extra-screens.html:236 `.card{margin-top:12px;padding:12px 14px;font:12px/18px
// ui-monospace,Consolas,monospace;color:var(--color-ink-2);direction:ltr;text-align:left}` — log lines
// are never translated (the plan's Global Constraint: log lines are LtrText). Each line renders as its
// own Text with an array style rather than routing through Txt (which flattens with StyleSheet.flatten)
// so an error line's colour composes as its own style-array entry.
const FONT_FAMILY = Platform.select({ web: 'ui-monospace, Consolas, monospace', android: 'monospace', default: 'Menlo' });

export function LogViewer({ lines }: { lines: { text: string; error: boolean }[] }) {
  const { color } = useTheme();
  const lineStyle = { fontFamily: FONT_FAMILY, fontSize: 12, lineHeight: 18, textAlign: 'left' as const, writingDirection: 'ltr' as const };
  return (
    <Card testID="log-viewer" padded={false} style={{ marginTop: 12, paddingVertical: 12, paddingHorizontal: 14, direction: 'ltr' }}>
      {lines.map((line, i) => (
        <Text key={i} style={[lineStyle, { color: line.error ? color.over : color['ink-2'] }]}>
          {line.text}
        </Text>
      ))}
    </Card>
  );
}

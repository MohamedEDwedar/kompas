import { memo, useCallback, type ReactElement } from 'react';
import { FlatList, Platform, Text, type ListRenderItem, type ViewStyle } from 'react-native';
import { ListSlice } from './List';
import { useTheme } from '@/lib/theme';

// prototype/parts/4c-extra-screens.html:236 `.card{margin-top:12px;padding:12px 14px;font:12px/18px
// ui-monospace,Consolas,monospace;color:var(--color-ink-2);direction:ltr;text-align:left}` — log lines
// are never translated (the plan's Global Constraint: log lines are LtrText). Each line renders as its
// own Text with an array style rather than routing through Txt (which flattens with StyleSheet.flatten)
// so an error line's colour composes as its own style-array entry.
const FONT_FAMILY = Platform.select({ web: 'ui-monospace, Consolas, monospace', android: 'monospace', default: 'Menlo' });
const LOG_CARD = { h: 14, v: 12, marginTop: 12 };
const LTR: ViewStyle = { direction: 'ltr' };
type Line = { text: string; error: boolean };

const LogLine = memo(function LogLine({ line, index, count }: { line: Line; index: number; count: number }) {
  const { color } = useTheme();
  return (
    <ListSlice index={index} count={count} card={LOG_CARD} separators={false} style={LTR}>
      <Text style={[{ fontFamily: FONT_FAMILY, fontSize: 12, lineHeight: 18, textAlign: 'left', writingDirection: 'ltr' }, { color: line.error ? color.over : color['ink-2'] }]}>
        {line.text}
      </Text>
    </ListSlice>
  );
});

/**
 * Performance A: the log is a virtualised list (a long log mounts a screenful of lines, not all of them) and the
 * scroll container of its screen: the screen's title and filters go in `header`, the export button in `footer`.
 * The lines draw one card, as before.
 */
export function LogViewer({ lines, header, footer, empty, contentContainerStyle }: { lines: Line[]; header?: ReactElement; footer?: ReactElement; empty?: ReactElement; contentContainerStyle?: ViewStyle }) {
  const renderItem = useCallback<ListRenderItem<Line>>(({ item, index }) => <LogLine line={item} index={index} count={lines.length} />, [lines.length]);
  return (
    <FlatList
      testID="log-viewer"
      data={lines}
      renderItem={renderItem}
      keyExtractor={(_l, i) => String(i)}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      ListEmptyComponent={empty}
      contentContainerStyle={contentContainerStyle}
      initialNumToRender={40}
      maxToRenderPerBatch={40}
      windowSize={11}
    />
  );
}

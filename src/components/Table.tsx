import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { useTheme, statusColor } from '@/lib/theme';

export type Cell = { text: string; tone?: 'ink' | 'ink-2' | 'tight' | 'fine' | 'edit'; sub?: string; bold?: boolean };

// prototype/parts/1-head.html:395-401 `.tbl`/`.tbl th`/`.tbl td`/`.tbl td.edit`/`.tbl tr.ruler-row td`
// (budget table, compare table). No HTML table on native: a head row + body rows, first column
// `flex:1` (start-aligned), other columns `flexShrink:0` end-aligned (task-2 brief). Numeric columns
// use LtrText — `.phone[dir="rtl"] .tbl td:not(:first-child){direction:ltr;unicode-bidi:isolate}`.
export function Table({ head, rows, rulers }: { head: string[]; rows: Cell[][]; rulers?: (ReactNode | null)[] }) {
  const { color } = useTheme();
  const toneColor = (tone?: Cell['tone']) => {
    if (tone === 'edit') return color.brand;
    if (tone === 'tight') return statusColor('tight').fg;
    if (tone === 'fine') return statusColor('fine').fg;
    if (tone === 'ink-2') return color['ink-2'];
    return color.ink;
  };
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 12, paddingTop: 4, paddingBottom: 8 }}>
        {head.map((h, i) => (
          <View key={i} style={i === 0 ? { flex: 1 } : { flexShrink: 0, alignItems: 'flex-end' }}>
            <Txt weight="500" color={color['ink-2']} numberOfLines={1} textStyle={{ fontSize: 12, lineHeight: 16 }}>{h}</Txt>
          </View>
        ))}
      </View>
      {rows.map((row, ri) => (
        <View key={ri}>
          <View style={{ flexDirection: 'row', gap: 12, paddingTop: 10, paddingBottom: 4, borderTopWidth: 1, borderTopColor: color.rule }}>
            {row.map((cell, ci) =>
              ci === 0 ? (
                <View key={ci} style={{ flex: 1 }}>
                  <Txt weight={cell.bold ? '600' : '400'} color={toneColor(cell.tone)} numberOfLines={1} textStyle={{ fontSize: 14, lineHeight: 20 }}>{cell.text}</Txt>
                  {cell.sub && <Txt style="small" color={color['ink-2']}>{cell.sub}</Txt>}
                </View>
              ) : (
                <View key={ci} style={{ flexShrink: 0, alignItems: 'flex-end' }}>
                  <LtrText weight={cell.bold ? '600' : (cell.tone === 'edit' ? '600' : '400')} color={toneColor(cell.tone)} numberOfLines={1} textStyle={{ fontSize: 14, lineHeight: 20 }}>{cell.text}</LtrText>
                  {cell.sub && <Txt style="small" color={color['ink-2']}>{cell.sub}</Txt>}
                </View>
              ),
            )}
          </View>
          {rulers?.[ri] != null && (
            <View testID={`table-ruler-${ri}`} style={{ paddingBottom: 8 }}>
              {rulers[ri]}
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

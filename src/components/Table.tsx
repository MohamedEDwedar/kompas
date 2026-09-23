import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { useTheme, statusColor } from '@/lib/theme';
import { useSession } from '@/state/session';

export type Cell = { text: string; tone?: 'ink' | 'ink-2' | 'tight' | 'fine' | 'edit'; sub?: string; bold?: boolean };

// prototype/parts/1-head.html:395-401 `.tbl`/`.tbl th`/`.tbl td`/`.tbl td.edit`/`.tbl tr.ruler-row td`
// (budget table, compare table). No HTML table on native: a head row + body rows, first column
// `flex:1` (start-aligned), other columns `flexShrink:0` end-aligned (task-2 brief). Numeric columns
// use LtrText — `.phone[dir="rtl"] .tbl td:not(:first-child){direction:ltr;unicode-bidi:isolate}`.
//
// `.tbl{font-size:14px}` / `.tbl th{font-size:12px}` set only font-size, not line-height — unlike
// `.t-meta`/`.t-small` (14/20, 12/16), which this table does NOT use. The inherited line-height is CSS
// `normal`, which depends on the loaded font's own metrics (task-8-brief.md: verified live against the
// prototype via getComputedStyle): IBM Plex Sans measures 18px at 14px / 15px at 12px (a 1000px probe
// gives an exact 1.3 ratio, rounded to whole pixels at small sizes), but IBM Plex Sans Arabic — loaded
// for `lang==='ar'` — measures 21px / 18px (its own, taller, ratio). Using the meta/small tokens' 20/16
// made every table row ~2.5px taller than the reference in en/nl; using the Latin 18/15 unconditionally
// left ar ~2.5-3px short per row instead — same compounding-down-the-column failure, opposite sign.
function normalLineHeight(fontSize: 14 | 12, lang: string): number {
  if (lang === 'ar') return fontSize === 14 ? 21 : 18;
  return fontSize === 14 ? 18 : 15;
}

export function Table({ head, rows, rulers }: { head: string[]; rows: Cell[][]; rulers?: (ReactNode | null)[] }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const headLineHeight = normalLineHeight(12, lang);
  const bodyLineHeight = normalLineHeight(14, lang);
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
            <Txt weight="500" color={color['ink-2']} numberOfLines={1} textStyle={{ fontSize: 12, lineHeight: headLineHeight }}>{h}</Txt>
          </View>
        ))}
      </View>
      {rows.map((row, ri) => (
        <View key={ri}>
          <View style={{ flexDirection: 'row', gap: 12, paddingTop: 10, paddingBottom: 4, borderTopWidth: 1, borderTopColor: color.rule }}>
            {row.map((cell, ci) =>
              ci === 0 ? (
                // prototype/parts/1-head.html:377 `.tbl td:first-child{text-align:start}` has no
                // line-clamp — a long label wraps in its flex:1 column (task-11 finding: Compare's own
                // "Koffie & snacks" -> ar "القهوة والوجبات الخفيفة" wraps to 2 lines, design/reference/
                // ar/insights-compare.png). No numberOfLines here, unlike the header row above (whose
                // four short words never wrap in any of the three languages).
                <View key={ci} style={{ flex: 1 }}>
                  <Txt weight={cell.bold ? '600' : '400'} color={toneColor(cell.tone)} textStyle={{ fontSize: 14, lineHeight: bodyLineHeight }}>{cell.text}</Txt>
                  {cell.sub && <Txt style="small" color={color['ink-2']}>{cell.sub}</Txt>}
                </View>
              ) : (
                <View key={ci} style={{ flexShrink: 0, alignItems: 'flex-end' }}>
                  <LtrText weight={cell.bold ? '600' : (cell.tone === 'edit' ? '600' : '400')} color={toneColor(cell.tone)} numberOfLines={1} textStyle={{ fontSize: 14, lineHeight: bodyLineHeight }}>{cell.text}</LtrText>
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

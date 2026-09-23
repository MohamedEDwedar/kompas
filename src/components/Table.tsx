import type { ReactNode } from 'react';
import { useCallback, useRef, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { useTheme, statusColor } from '@/lib/theme';
import { useSession } from '@/state/session';

// weight replaces the earlier `bold?: boolean` (task-11 controller ruling AB): the prototype's own two
// Totaal rows disagree on weight — PlanProposal's is 500 (3-scan-plan.html:196 `<b style="font-weight:
// 500">`), Compare's is 600 (7b-extra-js.html:52 `<b style="font-weight:600">`) — a real prototype
// inconsistency, noted for the PR rather than "fixed" one way. Only the label cell is bold in either
// prototype row; the amount/delta cells next to it are plain weight, so callers set `weight` on that one
// cell, not the whole row.
export type Cell = { text: string; tone?: 'ink' | 'ink-2' | 'tight' | 'fine' | 'edit'; sub?: string; weight?: '500' | '600' };

// prototype/parts/1-head.html:395-401 `.tbl`/`.tbl th`/`.tbl td`/`.tbl td.edit`/`.tbl tr.ruler-row td`
// (budget table, compare table). No HTML table on native: a head row + body rows, first column
// `flex:1` (start-aligned), other columns end-aligned (task-2 brief). Numeric columns use LtrText —
// `.phone[dir="rtl"] .tbl td:not(:first-child){direction:ltr;unicode-bidi:isolate}`.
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

  // controller ruling AC: HTML's own auto table layout sizes every non-first column to the widest cell
  // in that column across ALL rows (head included), then gives the first column whatever's left. The
  // earlier `flexShrink:0` approach sized each column independently PER ROW instead, so one row's wider
  // content (e.g. a bold "+ € 120" Totaal cell) never narrowed the label column in every other row the
  // way a real table's shared column width does — the exact gap that left Compare's own long Arabic
  // label ("القهوة والوجبات الخفيفة") one line short of the reference (task-11 report, "ids left
  // planned"). Measured by watching every real cell's own onLayout (its natural, unconstrained width —
  // these columns are never `alignItems:'stretch'`, so the Text's box is never forced wider by an
  // applied column width) and keeping the running max per column index; once a column's width is set,
  // narrower cells in it report a smaller onLayout width than the recorded max and are ignored, so this
  // converges after one pass and never oscillates. `undefined` (pre-measurement) falls back to the
  // previous per-row auto behaviour, same as before this ruling.
  const columnCount = head.length;
  const measured = useRef<number[]>(new Array(columnCount).fill(0));
  const [colWidths, setColWidths] = useState<(number | undefined)[]>(() => new Array(columnCount).fill(undefined));
  // Stage-exit fix (Phase 4): two gaps against the references (plan-budgets/plan-proposal/insights-
  // compare, every language). (1) RN Web's onLayout reports a rounded-down whole-pixel width (a 37.27px
  // "€ 420" reports 37), so a column pinned to exactly that `width` clipped its own widest cell into an
  // ellipsis ("€ 4…", "Propo…"): columns now take `minWidth`, which never clamps the text. (2) HTML's
  // auto layout on a `width:100%` table (1-head.html:375) hands any spare row width to EVERY column in
  // proportion to its max-content width, not all of it to the first one (reference plan-budgets: Nibud/
  // Your median/Limit each ~1.38× their content), so the first column's natural width is measured too
  // and the non-first columns are scaled by rowWidth / sum while the row has slack. No slack (Compare's
  // wide date heads) leaves scale at 1, i.e. the ruling-AC behaviour.
  const [rowWidth, setRowWidth] = useState(0);
  const reportWidth = useCallback((ci: number, e: LayoutChangeEvent) => {
    const width = Math.ceil(e.nativeEvent.layout.width);
    if (width <= measured.current[ci]) return;
    measured.current[ci] = width;
    setColWidths((prev) => {
      const next = [...prev];
      next[ci] = width;
      return next;
    });
  }, []);

  const known = colWidths.every((w) => w !== undefined);
  const total = known ? colWidths.reduce<number>((a, w) => a + (w ?? 0), 0) : 0;
  const scale = known && total > 0 && rowWidth > total ? rowWidth / total : 1;
  const colMin = (i: number) => (colWidths[i] === undefined ? undefined : colWidths[i]! * scale);

  return (
    <View>
      {/* prototype/parts/1-head.html:375-378 `.tbl{border-collapse:collapse}` / `.tbl th`/`.tbl td{padding:
          Npx 0 Mpx}` — zero horizontal padding and no border-spacing, so real adjacent columns touch with
          no gap at all; a `gap` here (an earlier, never-stress-tested approximation) ate real width that
          the max-content sync above now needs — Compare's own wide date-range head columns left the label
          column shorter than its own content once every column got its TRUE synced width, wrapping en/nl
          rows ("Boodschappen", "Koffie & snacks") that the reference never wraps (task-11 controller
          ruling AC fix-round-1 finding). */}
      <View style={{ flexDirection: 'row', paddingTop: 4, paddingBottom: 8 }} onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}>
        {head.map((h, i) => (
          <View key={i} style={i === 0 ? { flex: 1, alignItems: 'flex-start' } : { minWidth: colMin(i), flexShrink: 0, alignItems: 'flex-end' }}>
            <Txt
              weight="500"
              color={color['ink-2']}
              numberOfLines={1}
              onLayout={(e) => reportWidth(i, e)}
              textStyle={{ fontSize: 12, lineHeight: headLineHeight }}
            >
              {h}
            </Txt>
          </View>
        ))}
      </View>
      {rows.map((row, ri) => (
        <View key={ri}>
          <View style={{ flexDirection: 'row', paddingTop: 10, paddingBottom: 4, borderTopWidth: 1, borderTopColor: color.rule }}>
            {row.map((cell, ci) =>
              ci === 0 ? (
                // prototype/parts/1-head.html:377 `.tbl td:first-child{text-align:start}` has no
                // line-clamp — a long label wraps in its flex:1 column (task-11 finding: Compare's own
                // "Koffie & snacks" -> ar "القهوة والوجبات الخفيفة" wraps to 2 lines, design/reference/
                // ar/insights-compare.png). No numberOfLines here, unlike the header row above (whose
                // four short words never wrap in any of the three languages).
                <View key={ci} style={{ flex: 1, alignItems: 'flex-start' }}>
                  <Txt weight={cell.weight ?? '400'} color={toneColor(cell.tone)} onLayout={(e) => reportWidth(0, e)} textStyle={{ fontSize: 14, lineHeight: bodyLineHeight }}>{cell.text}</Txt>
                  {cell.sub && <Txt style="small" color={color['ink-2']} onLayout={(e) => reportWidth(0, e)}>{cell.sub}</Txt>}
                </View>
              ) : (
                <View key={ci} style={{ minWidth: colMin(ci), flexShrink: 0, alignItems: 'flex-end' }}>
                  <LtrText
                    weight={cell.weight ?? (cell.tone === 'edit' ? '600' : '400')}
                    color={toneColor(cell.tone)}
                    numberOfLines={1}
                    onLayout={(e) => reportWidth(ci, e)}
                    textStyle={{ fontSize: 14, lineHeight: bodyLineHeight }}
                  >
                    {cell.text}
                  </LtrText>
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

import { Press } from './primitives/Pressable';
import type { ReactNode } from 'react';
import { useCallback, useRef, useState } from 'react';
import { Platform, View, type LayoutChangeEvent } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { useTheme, statusColor } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';

// `text-align:end` of a paragraph in the UI's own language, for the rows too (ListRow, DueRow). An Arabic paragraph ends at the left: the web takes textAlign
// 'left' for it, but native reads textAlign as flow-relative in an RTL paragraph (Android TextLayoutManager.getTextAlignment: 'right' is ALIGN_OPPOSITE; iOS
// swaps the two), so the same end is 'right' there (review m2; to confirm on a phone).
export const textEnd = (lang: Lang): 'left' | 'right' => (lang === 'ar' && Platform.OS === 'web' ? 'left' : 'right');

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
// `normal`, which depends on the loaded font's own metrics (measured live against the prototype with
// the fonts loaded): Manrope gives 19px at 14px / 17px at 12px, Noto Sans Arabic (lang==='ar') 29px /
// 25px. Using the meta/small tokens' 20/16 instead would make every row drift against the reference.
function normalLineHeight(fontSize: 14 | 12, lang: string): number {
  if (lang === 'ar') return fontSize === 14 ? 29 : 25;
  return fontSize === 14 ? 19 : 17;
}

type OnLayout = (e: LayoutChangeEvent) => void;

// `.tbl th, .tbl td{padding-inline-start:10px}` except the first column (1-head.html, C2 review fix): every other column's
// measured width carries it, and its cells sit inside it.
const COL_GAP = 10;

// Column i's width from every column's max-/min-content and the row width (see the comment in Table).
// Slack: a minWidth of max-content scaled by rowWidth / sumMax. Squeezed: Chrome's min→max interpolation.
export function columnWidth(maxW: number[], minW: number[], rowWidth: number, i: number): { minWidth?: number; width?: number } {
  const sumMax = maxW.reduce((a, w) => a + w, 0);
  const sumMin = minW.reduce((a, w) => a + w, 0);
  if (sumMax <= 0) return {};
  if (sumMax <= rowWidth) return { minWidth: maxW[i] * (rowWidth / sumMax) };
  const f = sumMax > sumMin ? Math.min(1, Math.max(0, rowWidth - sumMin) / (sumMax - sumMin)) : 0;
  return { width: minW[i] + (maxW[i] - minW[i]) * f };
}

// onRowPress: a tappable row (PlanBudgets → its limit sheet); no visual change.
type TableProps = { head: string[]; rows: Cell[][]; rulers?: (ReactNode | null)[]; onRowPress?: (row: number) => void };

// The measured widths only ever grow (below), so a new language or new content must start from zero: the
// body is keyed by the language and every text it shows (review m3 — a cached query switching en → ar or
// back would otherwise keep the other language's wider columns).
export function Table(props: TableProps) {
  const lang = useSession((s) => s.lang);
  const sig = `${lang}:${JSON.stringify([props.head, props.rows.map((r) => r.map((c) => [c.text, c.sub ?? '']))])}`;
  return <TableBody key={sig} {...props} />;
}

function TableBody({ head, rows, rulers, onRowPress }: TableProps) {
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

  // HTML's auto table layout on a `width:100%` table (1-head.html:375) — controller ruling AC, the
  // stage-exit fix and close-out triage #1. Every column's widths come from the hidden measure layer
  // below, never from the real cells (whose widths are what gets set): max-content = its widest cell on
  // one line, min-content = its widest single word.
  //  - Slack (sum of max <= row width): the non-first columns get their max-content scaled by
  //    rowWidth / sum, i.e. the spare width is shared in proportion to content width (reference
  //    plan-budgets: Nibud/Your median/Limit each ~1.38x their content); the first column is flex:1 and
  //    takes the rest. This is the earlier behaviour, unchanged.
  //  - No slack (Arabic Compare's long date heads): each column gets
  //    min + (max - min) * (rowWidth - sumMin) / (sumMax - sumMin), the interpolation Chrome uses —
  //    measured on the prototype, ar compare's columns are 110.05 / 96.59 / 90.13 / 41.23 of 338, exactly
  //    this formula. Cells then wrap inside their column (the two date heads onto two lines, the "+ € 120"
  //    total too), as in design/reference/ar/insights-compare.png.
  // Widths are ceil'd whole pixels (RN Web's onLayout rounds down: a 37.27px "€ 420" reports 37, which
  // clipped cells to an ellipsis before) and only ever grow, so the measure converges in one pass.
  const columnCount = head.length;
  // -1 = not reported yet (an empty cell legitimately reports 0).
  const maxRef = useRef<number[]>(new Array(columnCount).fill(-1));
  const minRef = useRef<number[]>(new Array(columnCount).fill(0));
  const [maxW, setMaxW] = useState<number[]>(() => new Array(columnCount).fill(-1));
  const [minW, setMinW] = useState<number[]>(() => new Array(columnCount).fill(0));
  const [rowWidth, setRowWidth] = useState(0);
  const grow = useCallback((kind: 'max' | 'min', ci: number, e: LayoutChangeEvent) => {
    const ref = kind === 'max' ? maxRef : minRef;
    const width = Math.ceil(e.nativeEvent.layout.width) + (ci > 0 ? COL_GAP : 0);
    if (width <= ref.current[ci]) return;
    ref.current[ci] = width;
    (kind === 'max' ? setMaxW : setMinW)((prev) => {
      const next = [...prev];
      next[ci] = width;
      return next;
    });
  }, []);

  const known = rowWidth > 0 && maxW.every((w) => w >= 0);
  const colWidth = (i: number) => (known ? columnWidth(maxW, minW, rowWidth, i) : {});
  // th/td `text-align:end` (only visible once a cell wraps). The numeric body cells are LTR paragraphs, where
  // 'right' is the end on every platform. The Arabic head cells are RTL paragraphs: textEnd.
  const headAlign = textEnd(lang);

  const headText = (h: string, i: number, onLayout?: OnLayout) => (
    <Txt weight="500" color={color['ink-2']} onLayout={onLayout} textStyle={{ fontSize: 12, lineHeight: headLineHeight, ...(i > 0 ? { textAlign: headAlign } : null) }}>
      {h}
    </Txt>
  );
  const labelText = (cell: Cell, onLayout?: OnLayout) => (
    <Txt weight={cell.weight ?? '400'} color={toneColor(cell.tone)} onLayout={onLayout} textStyle={{ fontSize: 14, lineHeight: bodyLineHeight }}>{cell.text}</Txt>
  );
  const numText = (cell: Cell, onLayout?: OnLayout) => (
    <LtrText weight={cell.weight ?? (cell.tone === 'edit' ? '600' : '400')} color={toneColor(cell.tone)} onLayout={onLayout} textStyle={{ fontSize: 14, lineHeight: bodyLineHeight, textAlign: 'right' }}>
      {cell.text}
    </LtrText>
  );
  const subText = (sub: string, onLayout?: OnLayout) => <Txt style="small" color={color['ink-2']} onLayout={onLayout}>{sub}</Txt>;

  // Every text the measure layer needs, with its column and its own renderer (same font, weight, size).
  const measureItems: { ci: number; text: string; render: (text: string, onLayout: OnLayout) => ReactNode }[] = [
    ...head.map((h, ci) => ({ ci, text: h, render: (x: string, on: OnLayout) => headText(x, ci, on) })),
    ...rows.flatMap((row) => row.flatMap((cell, ci) => [
      { ci, text: cell.text, render: (x: string, on: OnLayout) => (ci === 0 ? labelText({ ...cell, text: x }, on) : numText({ ...cell, text: x }, on)) },
      ...(cell.sub ? [{ ci, text: cell.sub, render: (x: string, on: OnLayout) => subText(x, on) }] : []),
    ])),
  ];
  // Min-content breaks where the browser may break a line: at ordinary white space, never at a no-break space (Arabic's
  // "٤٢٠ يورو" is one unbreakable amount).
  const words = (text: string) => text.split(/[ \t\n]+/).filter(Boolean);

  return (
    <View>
      {/* Measure layer: invisible, zero-size, hidden from accessibility (and so from RNTL queries), with a
          10000px-wide inner box so every text reports its unwrapped width — once whole (max-content) and
          once per word (min-content). */}
      <View style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden', opacity: 0 }} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={{ position: 'absolute', width: 10000, alignItems: 'flex-start' }}>
          {measureItems.map((m, k) => (
            <View key={k} style={{ alignItems: 'flex-start' }}>
              {m.render(m.text, (e) => grow('max', m.ci, e))}
              {words(m.text).map((w, wi) => (
                <View key={wi} style={{ alignItems: 'flex-start' }}>{m.render(w, (e) => grow('min', m.ci, e))}</View>
              ))}
            </View>
          ))}
        </View>
      </View>
      {/* prototype/parts/1-head.html:375-378 `.tbl{border-collapse:collapse}` / `.tbl th`/`.tbl td{padding:
          Npx 0 Mpx}` — zero horizontal padding and no border-spacing, so adjacent columns touch with no
          gap (a `gap` here ate real width the column sizing above needs). */}
      {/* Invisible (but laid out, so the page does not move) until the widths land: the first frame is per-row
          auto layout, which on native would visibly overflow and snap on ar Compare (review m1). */}
      <View style={{ opacity: known ? 1 : 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', paddingTop: 4, paddingBottom: 8 }} onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}>
        {head.map((h, i) => (
          <View key={i} style={i === 0 ? { flex: 1, alignItems: 'flex-start' } : { ...colWidth(i), flexShrink: 0, alignItems: 'flex-end', paddingStart: COL_GAP }}>
            {headText(h, i)}
          </View>
        ))}
      </View>
      {rows.map((row, ri) => (
        <View key={ri}>
          {/* `.tbl td` sets no vertical-align, so cells take the table default (middle): in a row where
              one cell wraps, the others centre on it (reference ar insights-compare). */}
          <Press disabled={!onRowPress} onPress={() => onRowPress?.(ri)} accessibilityRole={onRowPress ? 'button' : undefined} style={{ flexDirection: 'row', alignItems: 'center', paddingTop: 10, paddingBottom: 4, borderTopWidth: 1, borderTopColor: color.rule }}>
            {row.map((cell, ci) =>
              ci === 0 ? (
                // prototype/parts/1-head.html:377 `.tbl td:first-child{text-align:start}` has no
                // line-clamp — a long label wraps in its flex:1 column (ar "القهوة والوجبات الخفيفة",
                // design/reference/ar/insights-compare.png). No cell has numberOfLines: a squeezed column
                // wraps, like the HTML table (triage #1).
                <View key={ci} style={{ flex: 1, alignItems: 'flex-start' }}>
                  {labelText(cell)}
                  {cell.sub && subText(cell.sub)}
                </View>
              ) : (
                // `direction:ltr` cells: text-align:end is the column's right edge in every language, so in
                // an RTL row (where flex-end is the left) Arabic aligns them to flex-start.
                <View key={ci} style={{ ...colWidth(ci), flexShrink: 0, alignItems: lang === 'ar' ? 'flex-start' : 'flex-end', paddingStart: COL_GAP }}>
                  {numText(cell)}
                  {cell.sub && subText(cell.sub)}
                </View>
              ),
            )}
          </Press>
          {rulers?.[ri] != null && (
            <View testID={`table-ruler-${ri}`} style={{ paddingBottom: 8 }}>
              {rulers[ri]}
            </View>
          )}
        </View>
      ))}
      </View>
    </View>
  );
}

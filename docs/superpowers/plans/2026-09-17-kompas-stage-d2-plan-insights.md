# Kompas Stage D2 — Plan and Insights Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The 24 screens of the Plan (15 ids) and Inzicht (9 ids) groups render the demo dataset pixel-close to their reference images in EN, NL and AR, using one code component per prototype component and react-native-svg for every chart.

**Architecture:** Same shape as D1: components in `src/components/` (charts under `src/components/charts/`), screens in `src/screens/` re-exported from `app/`, data through TanStack Query hooks whose pure `buildX()` mappers are unit-tested on the fixture. The spend-tree (subcategory/product) tables of phone spec §26 do not exist before Phase 4, so D2 adds a demo analytics module that the analytics repository returns in demo mode; Phase 4 replaces its body with real queries and keeps the interface. Small pure engine functions (leaks ranking, what-if, proposal) are added here for the demo and hardened in Phases 3 and 8.

**Tech Stack:** Expo + expo-router, react-native-svg, `@react-native-community/slider` (installed here), @tanstack/react-query, zustand, drizzle-orm, @testing-library/react-native, Playwright visual test from `tools/design-sync/`.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §4 and §6 (Stage D2); `kompas-ui-spec.md` §4, §5.16–§5.21, §5.36–§5.47; prototype parts `1-head.html` (CSS lines 177–182 kv/figures, 250–257 confirm, 286 slider, 309–310 bar-share, 331–377 charts/tables), `3-scan-plan.html` lines 79–236, `4-insights-settings.html` lines 1–72, `4b-extra-screens.html` lines 145–264, `4c-extra-screens.html` lines 1–87, `5-sheets.html` lines 64–82 and 132–146, `5b-extra-sheets.html` lines 42–107 and 147, `7-js.html` (`renderBudgets`, `renderInsights`, `whatIf`, `spark`), `7b-extra-js.html` (SUBCATS, PRODUCTS, MOVERS_*, PREV, sparks).

## Global Constraints

- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Stage 0 and D1 are complete. Reuse by exact name: `t`, `tr`, composers in `src/i18n/compose.ts`, `useTheme`, `categoryColor`, `statusColor`, `tint`, `fontFamily`, `formatCents`, `MoneyText`, `Txt`, `LtrText`, `Press`, `Chip`, `Avatar`, `initials`, `Tile`, `Card`, `Button`, `PaceRuler`, `SectionHeader`, `ScreenHeader`, `List`, `ListRow`, `EmptyState`, `Segmented`, `Switch`, `AmountInput`, `Verdict`, `Sheet`, `Dialog`, `useOverlay`, `cycleFor`, `safeToSpend`, `paceStatus`, `purchaseCheck`, repos in `src/data/repos/`, `getDb`, `useClock`, `useSession`.
- No hex/rgb literals outside `theme/`; no inline user-facing text (drift check). Every string id named below must be verified against `i18n/nl.json` (`node -e "console.log(require('./i18n/nl.json')['<id>'])"`); if undefined, search `design/strings.json` for the Dutch text and use the real slug.
- Pixel budget: within `KOMPAS_DIFF` of `design/reference/<lang>/<id>.png` at 412 × 915, light, `en`/`nl`/`ar`. Never lower the threshold per screen.
- Charts are react-native-svg only. Sparklines reproduce `spark()` from `7-js.html` exactly (polygon fill 14 % + polyline 1.75 + end dot r 2.5 with a 2 px `sheet` ring).
- Arabic mirrors layout; amounts, dates and IBANs use `MoneyText`/`LtrText`. SVG charts do not mirror (wrap in a `View` with `direction: 'ltr'`) except bar-shares and progress bars, which follow the layout direction.
- Commit after every task with the attribution lines from the session's system reminder. `routes.json` status flips to `done` only after the visual test passes for that id in all three languages.

## File structure created by this stage

```
src/components/charts/Sparkline.tsx · BarPair.tsx · Donut.tsx · CycleBars.tsx · MonthStrip.tsx · ProgressBar.tsx · CoverageBar.tsx · BarShare.tsx
src/components/Table.tsx                  .tbl: header row, hairlined rows, end-aligned numeric cells, optional ruler rows
src/components/Arrow.tsx                  .arrow up/down/flat pill
src/components/HealthFigure.tsx · HealthBlock.tsx
src/components/ConfirmCard.tsx · SenderCard.tsx · RankedRow.tsx · MoverRow.tsx · Narration.tsx · LiabilityCard.tsx · CycleSelector.tsx · WhatIfResult.tsx · BasketCompare.tsx · OnlineShare.tsx · SliderField.tsx · KvRow.tsx · SeenList.tsx
src/components/sheets/CandidateEdit.tsx · WishDecide.tsx · ProvisionEdit.tsx · GoalEdit.tsx · LiabilityEdit.tsx · PurchaseAdd.tsx · ContractEdit.tsx
src/engine/leaks.ts · whatIf.ts · proposal.ts · __tests__/
src/data/demo/analytics.ts                 subcategory/product tree, movers, compare, 12-cycle series, leaks, health series
src/data/repos/analytics.ts · plan.ts (extended) · wishlist.ts · liabilities.ts · contracts.ts · provisions.ts · goals.ts · income.ts · candidates.ts
src/hooks/usePlan.ts · useConfirmQueue.ts · useIncome.ts · useFixed.ts · useFixedDetail.ts · useProvisions.ts · useGoals.ts · useBudgets.ts · useWhatIf.ts · useProposal.ts · useWishlist.ts · useLiabilities.ts · useContracts.ts · useInsights.ts · useCategory.ts · useLeaks.ts · useHealth.ts · useGroceries.ts · useSubcategory.ts · useProduct.ts · useMovers.ts · useCompare.ts
src/screens/Plan*.tsx (11) · Insights*.tsx (9)
app/(tabs)/plan/{index,confirm,income,fixed/index,fixed/[id],provisions,goals,budgets,proposal,what-if,wishlist,outstanding,contracts}.tsx
app/(tabs)/insights/{index,category/[id],groceries/index,groceries/[sub]/index,groceries/[sub]/[product],movers,compare,leaks,health}.tsx
```

---

### Task 1: Chart primitives — Sparkline, ProgressBar, BarShare, BarPair, Donut, CycleBars, MonthStrip, CoverageBar

**Files:**
- Create: `src/components/charts/Sparkline.tsx`, `ProgressBar.tsx`, `BarShare.tsx`, `BarPair.tsx`, `Donut.tsx`, `CycleBars.tsx`, `MonthStrip.tsx`, `CoverageBar.tsx`, `src/components/charts/__tests__/charts.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export function sparkPoints(pts: number[], w: number, h: number): { line: string; area: string; last: { x: number; y: number } }; // pure; the prototype's spark() maths
  export function Sparkline(p: { points: number[]; width?: number; height?: number; color: string; fill?: boolean }): JSX.Element; // default 80×28
  export function ProgressBar(p: { fraction: number; color?: string; height?: number }): JSX.Element; // .progress: 10 px, radius 5, 15 % tint track, gradient color→hero-2 fill, margin-top 10
  export function BarShare(p: { fraction: number; color?: string }): JSX.Element;                     // .bar-share: 80×6 inline, rule track, radius 3, margin-end 8
  export function BarPair(p: { label: string; color: string; plannedFraction?: number; actualFraction: number; over?: boolean; amount: ReactNode }): JSX.Element; // .barpair grid 110px/1fr/auto
  export function Donut(p: { slices: { key: string; label: string; cents: number; color: string }[]; centerTop: string; centerBottom: string }): JSX.Element; // 120 px ring r 15.9 stroke 7, gaps 1.2, legend on the right
  export function CycleBars(p: { values: number[]; max: number; currentIndex: number; currentColor: string; median?: number; reference?: { value: number; label: string } }): JSX.Element; // .bars12
  export function MonthStrip(p: { months: { label: string; on: boolean; income?: boolean; now?: boolean }[] }): JSX.Element;
  export function CoverageBar(p: { title: string; pct: number; color: string; note: string; valueLabel: string }): JSX.Element; // Card with kv, ProgressBar, note
  ```

- [ ] **Step 1: Write the failing tests**

`src/components/charts/__tests__/charts.test.tsx`:
```tsx
import { render } from '@testing-library/react-native';
import { sparkPoints } from '../Sparkline';
import { Donut } from '../Donut';
import { CycleBars } from '../CycleBars';

test('sparkPoints matches the prototype spark() maths', () => {
  const r = sparkPoints([3, 5, 4, 6, 7, 9], 80, 28);
  // x: 2 + i/5*76 ; y: 25 - (v-3)/6*20
  expect(r.line.split(' ')[0]).toBe('2.0,25.0');
  expect(r.line.split(' ')[5]).toBe('78.0,5.0');
  expect(r.last).toEqual({ x: 78, y: 5 });
  expect(r.area.startsWith('2.0,28 ')).toBe(true);
});
test('sparkPoints with a flat series does not divide by zero', () => {
  expect(() => sparkPoints([5, 5, 5], 80, 28)).not.toThrow();
});
test('donut slices sum to 100 and leave 1.2 gaps', () => {
  const { getAllByTestId } = render(<Donut slices={[{ key: 'a', label: 'a', cents: 12800, color: '#000' }, { key: 'b', label: 'b', cents: 7400, color: '#000' }]} centerTop="€ 312" centerBottom="7 bonnen" />); // eslint-disable-line design
  const dash = getAllByTestId('donut-slice').map((c) => c.props.strokeDasharray);
  expect(dash[0]).toBe(`${(12800 / 20200 * 100 - 1.2).toFixed(4)} ${(100 - 12800 / 20200 * 100 + 1.2).toFixed(4)}`);
});
test('cycle bars scale heights against max and mark the current cycle', () => {
  const { getAllByTestId } = render(<CycleBars values={[310, 620]} max={620} currentIndex={1} currentColor="#000" />); // eslint-disable-line design
  const bars = getAllByTestId('cycle-bar');
  expect(bars[0].props.style).toEqual(expect.objectContaining({ height: '50%', opacity: 0.55 }));
  expect(bars[1].props.style).toEqual(expect.objectContaining({ height: '100%', opacity: 1 }));
});
```

- [ ] **Step 2: Run** → `npx jest src/components/charts` → FAIL, modules not found.

- [ ] **Step 3: Implement**

`Sparkline.tsx` (from `spark()` in `7-js.html` line 104):
```tsx
import { View } from 'react-native';
import Svg, { Polygon, Polyline, Circle } from 'react-native-svg';
import { useTheme } from '@/lib/theme';

export function sparkPoints(pts: number[], w: number, h: number) {
  const mn = Math.min(...pts), mx = Math.max(...pts) || 1;
  const span = mx - mn || 1;
  const p = pts.map((v, i) => [2 + (i / (pts.length - 1)) * (w - 4), h - 3 - ((v - mn) / span) * (h - 8)]);
  const line = p.map((a) => a.map((n) => n.toFixed(1)).join(',')).join(' ');
  const last = p[p.length - 1];
  return { line, area: `${p[0][0].toFixed(1)},${h} ${line} ${last[0].toFixed(1)},${h}`, last: { x: last[0], y: last[1] } };
}
export function Sparkline({ points, width = 80, height = 28, color, fill = true }: { points: number[]; width?: number; height?: number; color: string; fill?: boolean }) {
  const { color: c } = useTheme();
  const { line, area, last } = sparkPoints(points, width, height);
  return (
    <View style={{ width, height, direction: 'ltr' }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`}>
        {fill && <Polygon points={area} fill={color} opacity={0.14} />}
        <Polyline points={line} stroke={color} strokeWidth={1.75} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={last.x} cy={last.y} r={2.5} fill={color} stroke={c.sheet} strokeWidth={2} />
      </Svg>
    </View>
  );
}
```

`Donut.tsx` (from `renderInsights()`): ring `Circle cx=21 cy=21 r=15.9 strokeWidth=7 fill="none"` per slice, `strokeDasharray="${len-1.2} ${100-len+1.2}"`, `strokeDashoffset={-offset}`, `strokeLinecap="round"`, the whole `Svg` rotated −90° (`transform={[{ rotate: '-90deg' }]}` on the wrapping View); `.donut-wrap` row gap 20 margin-top 8; centre overlay 600 16/20 + small 11/14 ink-2; legend column gap 5, 14 px, each row space-between with a 10 px swatch (radius 3) margin-end 8 and a `MoneyText whole`.

`CycleBars.tsx` (`.bars12` 357–362): row, align flex-end, gap 5, height 130, margin-top 28, 1 px bottom rule; each bar flex 1, `height: \`${v/max*100}%\``, radius 4 4 0 0, gradient `hero-2 → brand-deep` at opacity .55; current bar opacity 1 with gradient `currentColor → currentColor darkened` (the prototype's second stop `#157A52` is not a token: use `tint`-free `currentColor` for both stops and raise the token in the PR); median line: absolute, 2 px solid brand at `bottom: median/max*100%`; reference line: 2 px dashed tight (`StrokeDasharray` via an `Svg Line`) with a pill label (12 px 500 tight on tight-bg, padding 1 6, radius 6) at end, top −20. Under the chart the screen renders the two `small ink-2` axis labels.

`MonthStrip.tsx` (363–367): 12-column grid gap 4 margin-top 12, each column centred, gap 6, 12 px ink-2; dot 8 px rule / `category.potjes` when on / `category.inkomen` when income; `now` label brand 600.

`ProgressBar`, `BarShare`, `BarPair` (331–338: grid 110 px label with 10 px swatch + 500 14 px, bars column gap 4 — planned 4 px 18 % tint, actual 8 px colour or `over`, amount end-aligned 14 px ink-2 with bold ink part), `CoverageBar` (a `Card` padding 12 16 with kv `title` / `<b>pct %</b> van de uitgaven`, `ProgressBar` in the category colour, note meta ink-2 margin-top 6).

- [ ] **Step 4: Run tests, commit**

Run: `npx jest src/components/charts` → pass; `npm run drift` → `no drift`.
```powershell
git add src/components/charts
git commit -m "D2: chart primitives (sparkline, donut, cycle bars, month strip, progress)"
```

---

### Task 2: Data-display components — Table, Arrow, HealthFigure, HealthBlock, KvRow, SeenList, RankedRow, MoverRow, Narration, CycleSelector, BasketCompare, OnlineShare, SliderField

**Files:**
- Create: `src/components/Table.tsx`, `Arrow.tsx`, `HealthFigure.tsx`, `HealthBlock.tsx`, `KvRow.tsx`, `SeenList.tsx`, `RankedRow.tsx`, `MoverRow.tsx`, `Narration.tsx`, `CycleSelector.tsx`, `BasketCompare.tsx`, `OnlineShare.tsx`, `SliderField.tsx`, `src/components/__tests__/display.test.tsx`
- Install: `npx expo install @react-native-community/slider`

**Interfaces:**
- Produces:
  ```ts
  export function KvRow(p: { k: ReactNode; v: ReactNode; minHeight?: number; onPress?: () => void; bold?: string }): JSX.Element; // .kv: row, baseline, space-between, gap 12, min-height 32; key 14 px ink-2, `bold` part 16 px ink
  export function SeenList(p: { rows: { date: string; cents: number; muted?: boolean }[] }): JSX.Element; // "Gezien" card: kv rows min-height 44, meta ink-2 date, MoneyText m
  export type Cell = { text: string; tone?: 'ink' | 'ink-2' | 'tight' | 'fine' | 'edit'; sub?: string; bold?: boolean };
  export function Table(p: { head: string[]; rows: Cell[][]; rulers?: (ReactNode | null)[] }): JSX.Element; // .tbl: 14 px; th 12 px 500 ink-2 end-aligned (first start) padding 4 0 8; td padding 10 0 4, hairline top, tabular; edit = brand 600; rulers[i] rendered as a full-width row (no hairline, padding 0 0 8) after row i
  export function Arrow(p: { dir: 'up' | 'down' | 'flat' }): JSX.Element; // 22 px pill radius 7, 13 px 600: up fine/fine-bg, down over/over-bg, flat ink-2/paper, margin-start 4
  export function HealthFigure(p: { items: { value: string; label: string; arrow: 'up' | 'down' | 'flat'; color: string }[] }): JSX.Element; // 2-col grid gap 10, cards radius 14 padding 12 14 shadow, 3 px top border colour, value 26/32 600 tabular + Arrow, label 13/18 ink-2
  export function HealthBlock(p: { value: string; arrow: 'up' | 'down' | 'flat'; title: string; meaning: string; points: number[]; color: string }): JSX.Element; // review-sec card with 4 px start border, kv (amount-l + Arrow | Sparkline 120×36), body 500 title, meta meaning
  export function RankedRow(p: { name: string; avatarInitials?: string; avatarKey?: string; chip?: { label: string; status?: 'tight' } | null; share?: { fraction: number; label: string; muted?: boolean }; sub?: string; amountCents: number; amountMuted?: boolean; delta?: { text: string; tone: 'tight' | 'fine' | 'ink-2' }; onPress?: () => void }): JSX.Element; // .row.two with end column (amount over delta)
  export function MoverRow(p: { name: string; category: string; deltaCents: number; color: string }): JSX.Element; // tile insight icon, +/− amount whole in tight/fine
  export function Narration(p: { toolChip?: string; text: string; link?: { label: string; onPress: () => void }; fontSize?: 15 | 16 }): JSX.Element; // Card padding 14 16
  export function CycleSelector(p: { label: string; onPrev: () => void; onNext: () => void }): JSX.Element; // kv with two IconButtons (chev-l/chev-r) pulled −10 outward, meta label
  export function BasketCompare(p: { intro: string; rows: { store: string; coverageLabel: string; cents: number }[] }): JSX.Element;
  export function OnlineShare(p: { cents: number; caption: string; pctLabel: string; fraction: number; color: string; breakdown: string }): JSX.Element;
  export function SliderField(p: { label: string; valueLabel: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }): JSX.Element; // .field with lbl row space-between then Slider (brand thumb/track)
  ```

- [ ] **Step 1: Write the failing test**

```tsx
import { render } from '@testing-library/react-native';
import { Table } from '../Table';
import { MoverRow } from '../MoverRow';
test('table renders head, cells and an optional ruler row', () => {
  const { getByText, getByTestId } = render(<Table head={['Categorie', 'Nibud']} rows={[[{ text: 'Boodschappen' }, { text: '€ 420', tone: 'ink-2' }]]} rulers={[<></>]} />);
  expect(getByText('Nibud')).toBeTruthy(); expect(getByText('€ 420')).toBeTruthy(); expect(getByTestId('table-ruler-0')).toBeTruthy();
});
test('mover row signs and colours the delta', () => {
  const { getByText } = render(<MoverRow name="Kleding · bol.com" category="Kleding" deltaCents={6000} color="#000" />); // eslint-disable-line design
  expect(getByText('+ € 60')).toBeTruthy();
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** each component from the CSS quoted in the interfaces (`1-head.html` lines 177–182, 351–356, 372–377, 405–408; `7b-extra-js.html` `moverRow`, `SUBCATS` row markup). `Table` is `View`-based (no HTML table): head row + body rows with `flexDirection: 'row'`; first column `flex: 1`, other columns `width` auto via `flexShrink: 0` and `alignItems: 'flex-end'`; cells `LtrText` for numbers.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/components package.json package-lock.json
git commit -m "D2: table, health, ranked/mover rows, narration, slider field"
```

---

### Task 3: ConfirmCard, SenderCard, LiabilityCard, WhatIfResult, and the seven D2 sheets

**Files:**
- Create: `src/components/ConfirmCard.tsx`, `SenderCard.tsx`, `LiabilityCard.tsx`, `WhatIfResult.tsx`, `src/components/sheets/CandidateEdit.tsx`, `WishDecide.tsx`, `ProvisionEdit.tsx`, `GoalEdit.tsx`, `LiabilityEdit.tsx`, `PurchaseAdd.tsx`, `ContractEdit.tsx`, `src/components/__tests__/confirm.test.tsx`
- Modify: `src/components/sheets/index.ts` (register `candidate`, `decide`, `provision`, `goal`, `liability`, `purchase`, `contract`)

**Interfaces:**
- Produces:
  ```ts
  export interface CandidateModel { id: number; name: string; initials: string; categoryKey: string; categoryLabel: string; amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly'; cadenceLabel: string; seenLabel: string; sure: boolean; day: number; seen: { date: string; cents: number }[] }
  export function ConfirmCard(p: { c: CandidateModel; onConfirm: () => void; onDismiss: () => void; onEdit: () => void; gone?: boolean }): JSX.Element; // .confirm: sheet bg, radius card, padding 14 16, margin-top 12, shadow; head row (avatar+name 500 | MoneyText); meta 14 ink-2 padding-start 52; chips row margin-top 8 padding-start 52 (category chip sm + `hoge zekerheid` fine chip sm); actions row gap 12 margin-top 12: primary 36 px auto-width radius 10 no shadow 14 px + text button. gone → opacity 0, maxHeight 0 over 180 ms
  export function SenderCard(p: { name: string; initials: string; avatarKey: string; meta: string; onAdd: () => void; onBlock: () => void }): JSX.Element; // ConfirmCard layout with title composer addSender(name) and actions t('toevoegen') / t('blokkeren')
  export function LiabilityCard(p: { name: string; initials: string; sourcesLabel: string; outstandingCents: number; next: { cents: number; date: string }; last: { cents: number; date: string }; onAdjust: () => void; onAddPurchase: () => void }): JSX.Element;
  export function WhatIfResult(p: { periodCents: number; dayCents: number; saveCents: number }): JSX.Element; // hero gradient card (reuse HeroNumber's gradient View) with three kv rows: key white 80 %, values MoneyText whole white; period value in `over` when negative
  ```

- [ ] **Step 1: Write the failing test**

```tsx
import { render, fireEvent } from '@testing-library/react-native';
import { ConfirmCard } from '../ConfirmCard';
const c = { id: 1, name: 'Disney+', initials: 'D', categoryKey: 'abonnementen', categoryLabel: 'Abonnementen', amountCents: 899, cadence: 'monthly' as const, cadenceLabel: 'maandelijks', seenLabel: 'gezien 3×, laatste 11 sep', sure: true, day: 11, seen: [] };
test('confirm card shows the sure chip and calls onConfirm', () => {
  const onConfirm = jest.fn();
  const { getByText } = render(<ConfirmCard c={c} onConfirm={onConfirm} onDismiss={() => {}} onEdit={() => {}} />);
  expect(getByText('hoge zekerheid')).toBeTruthy();
  fireEvent.press(getByText('Bevestigen')); expect(onConfirm).toHaveBeenCalled();
});
```
(Run the test with `lang: 'nl'` in the session store: `useSession.setState({ lang: 'nl' })` in `beforeAll`.)

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the four components and the sheets from the markup:

- `CandidateEdit` (`5-sheets.html` 64–82): title = name; fields `t('naam')`, `t('bedrag')` (`AmountInput`), `t('frequentie')` `Segmented` (`t('maandelijks')`, `t('per-kwartaal')`, `t('jaarlijks')`), `t('dag')` input `11e` (composer `ordinalDay(11)`), `t('categorie')` chip + text button `t('wijzig')` (28 px) → sheet `category`; `SectionHeader` `t('gezien')` margin-top 24 + `SeenList`; sticky `btn-row`: primary `t('bevestigen')` → toast `t('bevestigd')`, secondary `t('negeren')`.
- `WishDecide` (132–146): title composer `wishTitle(name, cents)` → `Sneakers · € 80`; meta composer `parkedOn(day)`; `Verdict` from `purchaseCheck` (word fits, lines from composers `daysOfAllowance`, `categoryAfter`, `thenPerDay`); sticky: `btn-row` primary `t('gekocht')` → toast `t('gekocht-genoteerd-als-kleding')`, secondary `t('laten-gaan')` → toast `t('laten-gaan')`; full-width text button margin-top 8 `t('nog-7-dagen')` → toast composer `moreDaysUntil(7, '20 sep')`.
- `ProvisionEdit` (`5b` 42–54): title; `t('naam')`; `t('per-jaar')` `AmountInput` (on change recompute monthly = yearly/12, `formatCents`); `t('maand')` `Segmented` (`april`, `oktober`, `t('anders')`); paper `Card` (no shadow) with kv `t('per-maand-opzij')` / monthly and meta `t('automatisch-berekend-pas-aan-als-je-wilt')`; toggle row `t('soort')` + 200 px `Segmented` (`kosten`/`inkomen`/`admin`); sticky primary `t('opslaan')` → toast `t('opgeslagen')`.
- `GoalEdit` (55–67): title `t('buffer')`; `t('doel')` 3000; `t('per-maand')` 250; `t('streefdatum-optioneel')` `juni 2027`; `t('saldo')` `Segmented` (`Spaarrekening NL•• 5678` via composer `savingsAccount(mask)`, `t('handmatig')`); meta `t('kompas-controleert-na-elke-salarisdag-of-de-overboeking-is-gedaan')`; sticky save.
- `LiabilityEdit` (68–80): title `Klarna`; meta `t('eerste-betaling-gezien-op-5-aug-wat-staat-er-nog-open')`; `t('openstaand-saldo')` 412; `t('termijn')` 103; `t('dag-van-de-maand')` `5e`; toggle-style row `t('bronnen')` / `bank ✓ · e-mail ✓`; sticky save.
- `PurchaseAdd` (81–93): title `t('klarna-aankoop')`; `t('winkel')` placeholder `t('bijv-zalando')`; `t('bedrag')`; `t('plan')` `Segmented` (`t('betaal-later-30-dagen')`, `t('in-3-delen')`); `t('categorie')` filter chips (Kleding pressed, Overig, Boodschappen); meta `t('telt-nu-volledig-mee-als-uitgave-niet-als-eerste-termijn')`; sticky primary `t('toevoegen')` → toast `t('aankoop-toegevoegd')`.
- `ContractEdit` (94–106): title; `t('soort')` filter chips (Energie pressed, Zorg, Telefoon, Internet, Verzekering, Anders); `t('aanbieder')`; `t('einddatum')` `1 mrt 2027`; `t('opzegtermijn-dagen')` `30`; `t('gekoppelde-vaste-last')` category chip potjes `Energie · Eneco € 145`; meta `t('melding-14-dagen-voor-de-opzegdeadline-30-jan-en-op-de-dag-zelf')`; sticky save.

In demo mode every save only toasts; persistence arrives in Phases 2, 4 and 6.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/components
git commit -m "D2: confirm/sender/liability cards, what-if result and seven plan sheets"
```

---

### Task 4: Engine additions — leaks, what-if, proposal

**Files:**
- Create: `src/engine/leaks.ts`, `src/engine/whatIf.ts`, `src/engine/proposal.ts`, `src/engine/__tests__/leaks.test.ts`, `whatIf.test.ts`, `proposal.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // leaks.ts — ponytail: rank by total; Phase 3 adds the "small, frequent" filter (median ticket < threshold, ≥ 3 visits)
  export interface LeakInput { key: string; name: string; visits: number; medianCents: number; totalCents: number; series: number[] }
  export function rankLeaks(items: LeakInput[]): LeakInput[];                        // desc by totalCents
  export function leaksTotal(items: LeakInput[]): number;
  // whatIf.ts — exactly whatIf() in 7-js.html
  export interface WhatIfInput { incomeCents: number; fixedCents: number; provisionsCents: number; fixedBudgetsCents: number; sliders: { key: string; cents: number }[]; toggles: { key: string; cents: number; off: boolean }[]; saveCents: number; days: number }
  export function simulate(i: WhatIfInput): { periodCents: number; dayCents: number; saveCents: number };
  // proposal.ts — cut every discretionary budget above its median down to the median; groceries untouched
  export interface ProposalRow { key: string; label: string; currentCents: number; proposedCents: number; deltaCents: number; note?: string }
  export function propose(budgets: { key: string; label: string; limitCents: number; medianCents: number | null; discretionary: boolean }[]): { rows: ProposalRow[]; totalCurrent: number; totalProposed: number };
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// whatIf.test.ts
import { simulate } from '../whatIf';
test('defaults reproduce the prototype: € 412 per period, € 13 per day, € 250 save', () => {
  const r = simulate({ incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, fixedBudgetsCents: 72000, sliders: [{ key: 'uiteten', cents: 9000 }, { key: 'kleding', cents: 15000 }, { key: 'bezorgd', cents: 6000 }], toggles: [{ key: 'gym', cents: 2900, off: false }, { key: 'netflix', cents: 1200, off: false }], saveCents: 25000, days: 31 });
  expect(r.periodCents).toBe(41200 - 0); // 2450-1830-165-250-(720+90+150+60)=−… see note
});
```
Compute the expected value from the prototype before finalising the test: `2450 − 1830 − 165 − 250 − (480+40+120+80+90+150+60) = −885`. The prototype's `whatIf()` therefore displays `− € 885`, while the static markup shows `€ 412`; the reference PNG was captured after `whatIf()` ran at boot, so **read `design/reference/en/plan-whatif.png` to see which figure is shown** and encode that in the test and in the fixture (`fixedBudgetsCents` is the sum of the non-slider budgets). Whichever it is, `simulate` must be `income − fixed(after toggles) − provisions − save − (fixedBudgets + sliders)` with `dayCents = periodCents / days`.

```ts
// proposal.test.ts
import { propose } from '../proposal';
test('proposal cuts eating out, delivery and clothing to their medians and keeps groceries', () => {
  const r = propose([
    { key: 'boodschappen', label: 'Boodschappen', limitCents: 48000, medianCents: 54000, discretionary: false },
    { key: 'uiteten', label: 'Uit eten', limitCents: 9000, medianCents: 7000, discretionary: true },
    { key: 'bezorgd', label: 'Bezorgd', limitCents: 6000, medianCents: 4000, discretionary: true },
    { key: 'koffie', label: 'Koffie & snacks', limitCents: 4000, medianCents: 3800, discretionary: true },
    { key: 'vervoer', label: 'Vervoer', limitCents: 12000, medianCents: 9500, discretionary: false },
    { key: 'kleding', label: 'Kleding', limitCents: 15000, medianCents: 10000, discretionary: true },
    { key: 'overig', label: 'Overig', limitCents: 8000, medianCents: 4000, discretionary: false },
  ]);
  expect(r.rows.map((x) => x.deltaCents)).toEqual([0, -2000, -2000, 0, 0, -5000, 0]);
  expect(r.totalProposed).toBe(93000);
});
```
(The prototype table shows Koffie & snacks unchanged at € 40 although its median is € 38, and Overig unchanged at € 80 with median € 40; therefore the rule is "cut only rows flagged discretionary **and** listed in the proposal's cut set", which for the demo is `uiteten`, `bezorgd`, `kleding` with proposed values 70/40/100 taken from `budgets.medianCents` **overridden by the fixture's `proposedCents`** — add `proposedCents` to the demo `budgets` rows (7000, 4000, 10000) and let `propose()` use `proposedCents ?? medianCents` for discretionary rows. Note this as a Phase 8 item in `docs/DECISIONS.md`.)

```ts
// leaks.test.ts
import { rankLeaks, leaksTotal } from '../leaks';
const L = [{ key: 'cc', name: 'Coffee Company', visits: 9, medianCents: 420, totalCents: 3800, series: [3, 5, 4, 6, 7, 9] }, { key: 'tb', name: 'Thuisbezorgd', visits: 3, medianCents: 1450, totalCents: 4400, series: [2, 1, 3, 2, 4, 3] }];
test('ranks by total, sums', () => { expect(rankLeaks(L)[0].key).toBe('tb'); expect(leaksTotal(L)).toBe(8200); });
```
The prototype's leaks list is in its own order (Coffee Company first) with total € 214 for five rows; `useLeaks` keeps fixture order in demo mode by passing `rankLeaks` only when not demo. Record this in the hook with a `ponytail:` comment.

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the three files. **Step 4: Run** → pass. **Step 5: Commit**

```powershell
git add src/engine
git commit -m "D2: leaks, what-if and proposal engine functions"
```

---

### Task 5: Demo analytics module, repositories and hooks

**Files:**
- Create: `src/data/demo/analytics.ts`, `src/data/repos/analytics.ts`, `candidates.ts`, `income.ts`, `provisions.ts`, `goals.ts`, `wishlist.ts`, `liabilities.ts`, `contracts.ts`, the 22 hooks listed in the file structure, `src/hooks/__tests__/plan.test.ts`, `src/hooks/__tests__/insights.test.ts`
- Modify: `src/data/demo/fixture.ts` (add `cycles` 12 rows with per-category totals for `boodschappen`, `healthScores` 12 rows, `budgets.proposedCents`, `incomeSources` 3 rows, `provisions` 4 rows incl. `Vakantiegeld` income, `goals` 2 rows, `wishlist` 2, `liabilities` 1 + purchases, `contracts` 5, `calendarEvents` months on/off, `alerts` unchanged), `src/data/repos/plan.ts` (extend)

**Interfaces:**
- Produces:
  ```ts
  // demo/analytics.ts — data the §26 tables will hold after Phase 4; values from 7b-extra-js.html and 4c markup
  export const demoAnalytics: {
    donut: { key: string; label: string; cents: number; colorKey: string }[];        // staple 128, vers 74, snack 41, drank 30, kant-en-klaar 22, huishouden 17 (euros)
    groceries12: number[]; groceriesMax: number;                                       // [452,489,510,533,498,571,544,520,602,556,538,312], 620
    stores: { name: string; visits: number; cents: number }[];
    subcats: { name: string; cents: number; pct: number; delta: string; trend: 'up' | 'down' | 'flat'; discretionary: boolean }[];
    withoutReceipt: { cents: number; pct: number };
    products: { name: string; buys: number; cents: number; delta: string; trend: 'up' | 'down' | 'flat' }[];
    product: { name: string; sub: string; cents: number; delta: string; series: number[]; pattern: [string, string][]; stores: { name: string; fraction: number; perKg: string; colorKey: string }[] };
    moversUp: { name: string; category: string; deltaCents: number; colorKey: string }[]; moversDown: same;
    prev: Record<string, number>;                                                      // PREV euros per budget key
    leaks: LeakInput[]; leaksColors: string[];
    health: { value: string; label: string; meaning: string; arrow: 'up' | 'down' | 'flat'; series: number[]; colorKey: string }[];
    basket: { store: string; coverage: number; cents: number }[];
    online: { cents: number; pct: number; breakdown: string };
    fixedSeries: number[]; productSeries: number[];
  };
  // repos/analytics.ts — ponytail: demo returns the module; Phase 4 replaces bodies with queries over subcategories/products
  export function getGroceriesTree(db, cycle): Promise<typeof demoAnalytics['subcats']>; getProducts(db, sub); getProduct(db, sub, product); getMovers(db, cycle); getComparison(db, cycle, mode); getLeaks(db, cycle); getHealthSeries(db); getDonut(db, cycle); getCategorySeries(db, key)
  // hooks — every hook exports its pure builder
  export function buildPlanHub(i): PlanHubModel; buildConfirmQueue(i); buildIncome(i); buildFixed(i); buildFixedDetail(i, id); buildProvisions(i); buildGoals(i); buildBudgets(i); buildProposal(i); buildWhatIf(i); buildWishlist(i); buildLiabilities(i); buildContracts(i); buildInsights(i); buildCategory(i, key); buildLeaks(i); buildHealth(i); buildGroceries(i); buildSubcategory(i, sub); buildProduct(i, sub, product); buildMovers(i); buildCompare(i, mode)
  export interface PlanHubModel { counts: { fixed: number; income: number; senders: number }; preview: CandidateModel[]; rows: { key: 'income' | 'fixed' | 'provisions' | 'goals' | 'budgets' | 'wishlist' | 'liabilities' | 'contracts'; label: string; icon: IconName; colorKey: string; value: string; route: string }[]; empty: boolean }
  ```

- [ ] **Step 1: Write the failing tests**

`src/hooks/__tests__/plan.test.ts`:
```ts
import { buildPlanHub } from '../usePlan';
import { buildFixed } from '../useFixed';
import { buildBudgets } from '../useBudgets';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { fixtureViews } from './views';   // shared helper from D1 Task 6, moved to its own file here

test('plan hub rows carry the prototype values', () => {
  const m = buildPlanHub({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.counts).toEqual({ fixed: 12, income: 2, senders: 2 });
  expect(m.rows.map((r) => r.value)).toEqual(['€ 3.300 op de 24e', '€ 1.830 per maand, 14 posten', '€ 165 per maand opzij', 'Buffer 32 %', '€ 1.120 per periode', '€ 329 geparkeerd', '€ 412', 'Energie loopt af 1 mrt']);
  expect(m.preview).toHaveLength(3);
});
test('fixed costs grouped by category with paid/expected labels', () => {
  const m = buildFixed({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.summary).toBe('€ 1.830 per maand · deze periode betaald € 680, nog € 1.150');
  expect(m.groups.map((g) => g.title)).toEqual(['Wonen', 'Verzekeringen', 'Abonnementen']);
  expect(m.groups[0].rows[0].status).toEqual({ text: 'verwacht 24 sep', tone: 'ink-2' });
  expect(m.groups[0].rows[2].status).toEqual({ text: '2 periodes niet gezien', tone: 'tight' });
});
test('budgets table rows', () => {
  const m = buildBudgets({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.total).toBe('€ 1.120 per periode · 24 aug – 23 sep');
  expect(m.rows[0]).toEqual(expect.objectContaining({ label: 'Boodschappen', nibud: '€ 420', median: '€ 540', limit: '€ 480' }));
  expect(m.rows[2].nibud).toBe('—');
});
```

`src/hooks/__tests__/insights.test.ts`:
```ts
import { buildInsights } from '../useInsights';
import { buildCompare } from '../useCompare';
import { buildGroceries } from '../useGroceries';
import { fixture } from '@/data/demo/fixture';
import { demoAnalytics } from '@/data/demo/analytics';
import { DEMO_NOW } from '@/lib/clock';
import { fixtureViews } from './views';

const input = { ...fixtureViews(fixture), analytics: demoAnalytics, now: DEMO_NOW, lang: 'nl' as const };
test('overview headline and bar pairs', () => {
  const m = buildInsights(input);
  expect(m.variableCents).toBe(64200); expect(m.deltaCents).toBe(12000);
  expect(m.barPairs[1]).toEqual(expect.objectContaining({ label: 'Uit eten', over: true }));
  expect(m.donut.centerTop).toBe('€ 312'); expect(m.leaks).toHaveLength(3);
});
test('compare table against previous period', () => {
  const m = buildCompare(input, 'previous');
  expect(m.rows.find((r) => r.label === 'Kleding')!.delta).toEqual({ text: '+ € 60', tone: 'tight' });
  expect(m.totals).toEqual({ a: '€ 642', b: '€ 522', delta: { text: '+ € 120', tone: 'tight' } });
});
test('groceries level 2 has nine subcategories plus the without-receipt row', () => {
  const m = buildGroceries(input);
  expect(m.rows).toHaveLength(9); expect(m.withoutReceipt.pct).toBe(22); expect(m.coveragePct).toBe(78);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**

Fixture additions must reproduce the prototype rows quoted in the tests: commitments with `categoryKey` (`wonen`: Huur 1150 day 24, Energie · Eneco 145 day 1, Gemeente 95 quarterly; `verzekeringen`: Zorgverzekering 142 day 28, Autoverzekering 68 day 3; `abonnementen`: Ziggo 52 day 10, Odido 27 day 15, Sportschool 29 day 1, Netflix 12 day 6, Spotify 11 day 9), each with `lastSeen` dates so `buildFixed` derives `betaald <day>` (last seen in this cycle), `verwacht <day>` (due later this cycle) or `N periodes niet gezien` (tight). Candidates (from `7-js.html` `CANDIDATES`) live in a `candidates` array of the fixture (a plain `recurring_candidates` table is created in Phase 2; for D2 keep them in `fixture.candidates` typed by `CandidateModel` and served by `repos/candidates.ts`). `buildPlanHub` computes `counts.fixed = 12`, `income = 2`, `senders = 2` from fixture counts (`candidates.filter(kind==='fixed')` etc.).

All Insights builders read `input.analytics` (the demo module in demo mode). `buildCompare` derives deltas from `analytics.prev` and the budgets' `spentCents`; tone `tight` for positive, `fine` for negative, `—` when zero.

- [ ] **Step 4: Run** → pass. **Step 5: Commit**

```powershell
git add src/data src/hooks
git commit -m "D2: demo analytics, plan/insights repositories and hooks"
```

---

### Task 6: Plan hub, empty state, To confirm, To confirm — senders

**Files:**
- Create: `src/screens/Plan.tsx`, `PlanConfirm.tsx`
- Modify: `app/(tabs)/plan/index.tsx`, `app/(tabs)/plan/confirm.tsx`, `routes.json` (`plan`, `plan-empty`, `plan-confirm`, `plan-confirm-mail` → `done`)

References: `3-scan-plan.html` 79–104 and the hub top (lines 70–78: header `t('plan')`, `SectionHeader` `t('te-bevestigen')` margin-top 8 + link composer `viewAllN(14)`, count chips), `4b-extra-screens.html` 145–163 (empty), 244–264 (senders).

- [ ] **Step 1: Plan hub**

Header title `t('plan')`. `SectionHeader` `t('te-bevestigen')` (first) with link `Alle 14 bekijken` (composer `viewAll(n)`) → `/plan/confirm`; chips row: count chips `bank` `12 vaste lasten` (composer `fixedCostsCount`), `cash` `2 inkomen` (composer `incomeCount`), `chat` `2 afzenders` (composer `sendersCount`) → `/plan/confirm?filter=mail`; three `ConfirmCard`s (`model.preview`) with confirm/dismiss → toast `t('bevestigd')`/`t('genegeerd')` and the card collapsing (`gone`); `SectionHeader` `t('je-plan')`; `List card` of eight `ListRow`s with `Tile` (icons/colours: cash/inkomen, bank/wonen, plan/potjes, star/sparen, scale/brand, bookmark/bezorgd, tx/openstaand, file/contracten) and `value` from `model.rows`, chevron, routes `/plan/income`, `/plan/fixed`, `/plan/provisions`, `/plan/goals`, `/plan/budgets`, `/plan/wishlist`, `/plan/outstanding`, `/plan/contracts`. `state=empty` → `SectionHeader` `t('te-bevestigen')`, `EmptyState` icon `upload` `t('na-het-importeren-vind-ik-hier-je-vaste-lasten')` + secondary `t('importeer-camt')` padding 24 16, `SectionHeader` `t('je-plan')`, five rows with value `t('nog-niets')` and no chevron.

- [ ] **Step 2: To confirm**

Header `back` `t('plan')`. Title row (row gap 12 margin-top 4): `Tile` check/abonnementen + `title` composer `toConfirm(14)`; filter chips margin-top 12: `Vaste lasten · 12` (pressed) / `Inkomen · 2` (composer `filterCount(label, n)`); `Button secondary` margin-top 16 composer `confirmAllSure(9)` → collapses all `sure` cards + toast; `ConfirmCard` list (5 from fixture); when all gone → `EmptyState` icon `check` `t('alles-bevestigd-nieuwe-posten-verschijnen-hier-vanzelf')`. Tapping a card name → sheet `candidate` with the candidate. `?filter=mail` (screen id `plan-confirm-mail`): title row `Tile` chat/verzekeringen + composer `sendersFound(2)`; three filter chips with `E-mail · 2` pressed; paragraph `t('alleen-onderwerp-en-afzender-zijn-gelezen-…')` meta ink-2 margin-top 12; two `SenderCard`s (bol.com/kleding, `noreply@bol.com · 'Je bestelling 12345' · 11 sep`; Thuisbezorgd/uiteten) → toasts composer `senderAdded(n)` / `t('afzender-geblokkeerd')`.

- [ ] **Step 3: Visual loop, drift, commit**

Set the four ids to `done`; `npx playwright test -c tools/design-sync/playwright.config.ts visual -g "plan-confirm|plan-empty|^plan ·"`; iterate on components until 12 tests pass. `npm run drift` → `24 of 61 done`.
```powershell
git add app src tools/design-sync/tests/routes.json
git commit -m "D2: Plan hub, empty state and confirm queues"
```

---

### Task 7: Income, Fixed costs, Fixed cost detail, Provisions, Goals

**Files:**
- Create: `src/screens/PlanIncome.tsx`, `PlanFixed.tsx`, `PlanFixedDetail.tsx`, `PlanProvisions.tsx`, `PlanGoals.tsx`
- Modify: `app/(tabs)/plan/income.tsx`, `fixed/index.tsx`, `fixed/[id].tsx`, `provisions.tsx`, `goals.tsx`, `routes.json` (`plan-income`, `plan-fixed`, `plan-fixed-detail`, `plan-provisions`, `plan-goals` → `done`)

References: `4b-extra-screens.html` 164–213, `3-scan-plan.html` 106–161.

- [ ] **Step 1: Income** — header `back` `t('plan')`; title `t('inkomen')`; meta composer `incomeSummary(2450, 24)` → `€ 2.450 per maand · salarisdag de 24e`; `SectionHeader` `t('bronnen')` + link `t('toevoegen')` → sheet `income`; `List card` rows (`.row.two`): income `Avatar` (`WB`, solid) + name + `salarisdag` fine chip sm + l2 `maandelijks, 24e`, `MoneyText sign plus`; `VG` avatar inkomen tint, `jaarlijks, mei`; `13` avatar, `jaarlijks, december · niet bevestigd`, amount in ink-2; chevrons; row press → sheet `income`. `SectionHeader` `t('gezien')` + `SeenList` (24 aug, 24 jul, 24 jun 2.450; 24 mei 4.410).

- [ ] **Step 2: Fixed costs** — title `t('vaste-lasten')`; meta `model.summary`; per group `SectionHeader` (Wonen/Verzekeringen/Abonnementen via `t('wonen')`, `t('verzekeringen')`, `t('abonnementen')`) + `List card` of `.row.two` rows: name, l2 cadence label composer `cadenceDay('maandelijks', 24)` → `maandelijks, 24e` (quarterly: `per kwartaal`), end column `MoneyText m` over status meta (`ink-2` or `tight`). Huur row → `/plan/fixed/demo-huur`.

- [ ] **Step 3: Fixed cost detail** — header `back` `t('vaste-lasten')` + right text button `t('bewerken')` → sheet `candidate`; identity row: `Avatar HW/wonen` + title `Huur` + meta `Woningstichting · maandelijks, 24e`; `Card` margin-top 16 padding 12 16 with `KvRow`s `t('bedrag')` / 1.150,00, `t('deze-periode')` / fine chip `verwacht 24 sep`, `t('categorie')` / category chip sm `Wonen`; `SectionHeader` `t('verloop')` + `Card` padding 14 16 with `Sparkline` 340×60 full-width (`analytics.fixedSeries`, colour wonen) and meta composer `fixedTrend(12, 1100, 1150, 'juli', 4.5)`; `SectionHeader` `t('contract')` + `List card` `ListRow` tile file/contracten `Huurcontract` sub `onbepaalde tijd · opzegtermijn 1 maand` → `/plan/contracts`; `SectionHeader` `t('gezien')` + `SeenList`; danger text button margin-top 24 `t('niet-meer-actief')` → dialog `inactive` (title `t('huur-niet-meer-actief')`, body `t('de-vaste-last-wordt-uit-je-plan-gehaald-eerdere-transacties-blijven-staan')`, secondary `t('annuleren')` autofocus, danger `t('niet-meer-actief')` → toast `t('huur-op-niet-actief-gezet')`).

- [ ] **Step 4: Provisions** — title `t('potjes-kalender')`; meta `t('eur-165-per-maand-opzij')` (composer `perMonthAside(165)`); `MonthStrip` from `calendarEvents` (on: jan, mrt, apr, mei, jul, nov, dec; now: sep); `SectionHeader` `t('gebeurtenissen')` + `List card` `.row.two` rows: name, l2 `juli · € 1.200 per jaar` (composer `monthYearly`), end column `€ 100 /mnd` (composer `perMonthShort`) over chip `gedekt` fine / `niet gedekt` tight; `Vakantiegeld` row l2 `mei · inkomen`, amount `+ € 1.960` whole plus. Row press → sheet `provision`.

- [ ] **Step 5: Goals** — title `t('spaardoelen')`; `SectionHeader` `t('buffer')` + link `t('bewerken')` → sheet `goal`; kv `MoneyText l whole` 960 / meta composer `ofTargetPct(3000, 32)`; `ProgressBar` 32 % sparen colour; meta margin-top 8 composer `perMonthOnTrack(250)`; sheet-bg block margin-top 20 (radius input, padding 12 14, 14/20 ink-2) `t('zet-een-periodieke-overboeking-in-de-abn-amro-app-…')`; `SectionHeader` `t('na-buffer')` + `List card` `ListRow` `Nieuwe laptop` sub `€ 1.400 · na buffer` value `€ 0` chevron.

- [ ] **Step 6: Visual loop, drift, commit** — five ids → `done`; `-g "plan-income|plan-fixed|plan-provisions|plan-goals"`; `npm run drift` → `29 of 61 done`.
```powershell
git add app src tools/design-sync/tests/routes.json
git commit -m "D2: income, fixed costs, fixed detail, provisions, goals"
```

---

### Task 8: Budgets, Proposal, What-if

**Files:**
- Create: `src/screens/PlanBudgets.tsx`, `PlanProposal.tsx`, `PlanWhatIf.tsx`
- Modify: `app/(tabs)/plan/budgets.tsx`, `proposal.tsx`, `what-if.tsx`, `routes.json` (`plan-budgets`, `plan-proposal`, `plan-whatif` → `done`)

References: `3-scan-plan.html` 163–219; `renderBudgets`, `whatIf` in `7-js.html`.

- [ ] **Step 1: Budgets** — title `t('budgetten')`; meta `model.total`; `btn-row` (gap 12, margin-top 16) of two secondary buttons `t('voorstel-maken')` → `/plan/proposal`, `t('wat-als')` → `/plan/what-if`; `Card` margin-top 20 padding 10 16 8 with `Table` head `[t('categorie'), t('nibud'), t('jouw-mediaan'), t('limiet')]`, rows per budget (nibud `ink-2` or `—`, limit `edit`), `rulers[i] = <PaceRuler compact … />`.

- [ ] **Step 2: Proposal** — header `back` `t('budgetten')`; title `t('voorstel')`; paragraph ink-2 margin-top 8 `t('je-variabele-uitgaven-liggen-eur-120-boven-je-limieten-…')`; `Card` with `Table` head `[t('categorie'), t('huidig'), t('voorstel'), t('verschil')]`, rows from `propose()` (Boodschappen with `sub` `waarvan snacks/drank € 71`; proposed cell `edit`, cut rows `tight` in proposal and delta; unchanged delta `—`; total row bold `€ 1.020 / € 930 / − € 90`); `btn-row`: primary `t('toepassen')` → `/plan/budgets` + toast `t('voorstel-toegepast')`, secondary `t('niet-nu')` → back.

- [ ] **Step 3: What-if** — title `t('wat-als')`; `WhatIfResult` margin-top 12 bound to `simulate()` of local state; `SectionHeader` `t('variabel')`; three `SliderField`s (Uit eten 0–150 = 90, Kleding 0–250 = 150, Bezorgd 0–120 = 60; value labels `formatCents whole`); `SectionHeader` `t('vaste-lasten')`; two `Switch` rows `t('zonder-sportschool')` / `€ 29 per maand`, `t('zonder-netflix')` / `€ 12 per maand`; `SectionHeader` `t('sparen')`; `SliderField` `t('buffer-per-maand')` 0–500 step 10 = 250; primary margin-top 24 `t('maak-dit-mijn-plan')` → `/plan/budgets` + toast `t('plan-opgeslagen')`. The initial figures must match the reference PNG (see Task 4 note).

- [ ] **Step 4: Visual loop, drift, commit** — three ids → `done`; `-g "plan-budgets|plan-proposal|plan-whatif"`; `32 of 61 done`.
```powershell
git add app src tools/design-sync/tests/routes.json
git commit -m "D2: budgets table, proposal and what-if"
```

---

### Task 9: Wishlist, Outstanding (liabilities), Contracts

**Files:**
- Create: `src/screens/PlanWishlist.tsx`, `PlanLiabilities.tsx`, `PlanContracts.tsx`
- Modify: `app/(tabs)/plan/wishlist.tsx`, `outstanding.tsx`, `contracts.tsx`, `routes.json` (`plan-wishlist`, `plan-liabilities`, `plan-contracts` → `done`)

References: `3-scan-plan.html` 221–236; `4b-extra-screens.html` 215–243.

- [ ] **Step 1: Wishlist** — title `t('wensenlijst')`; meta composer `parkedTotal(329)`; `List card` margin-top 20 of `.row.two` rows: `Sneakers` l2 `beslis nu` in tight, `MoneyText` 80,00; `Koptelefoon` l2 composer `decideInDays(14)`, 249,00; chevrons; press → sheet `decide`.

- [ ] **Step 2: Outstanding** — title `t('openstaand')`; meta composer `liabilitiesSummary(412, 1, '5 okt')`; `LiabilityCard` (Klarna, `KL`/openstaand, `bank ✓ · e-mail ✓ · PSD2 –`, 412, next 103 · 5 okt, last 103 · 5 sep, buttons 40 px 14 px `t('saldo-aanpassen')` → sheet `liability`, `t('aankoop-toevoegen')` → sheet `purchase`); `SectionHeader` `t('aankopen')` + `List card` rows: bol.com (`BC`/kleding, `e-mail` chip, l2 `3 × € 34,33 · volgende 5 okt`, 103,00 → `/purchases/demo-bol-103`), Zalando (`ZA`/overig, `e-mail` chip, `Betaal later · vervalt 28 sep`, 206,00), `Klarna (aankoop onbekend)` (`KL`, `?` chip, `gezien op bank 5 aug · wijs een winkel toe`, 103,00); `SectionHeader` `t('andere-aanbieders')` + `List card`: `Riverty, in3` tile chat/verzekeringen sub `herkend via e-mail zodra gekoppeld` with a text button `t('koppel-e-mail')` → `/settings/mail`; `ICS creditcard` tile upload/overig sub `maandoverzicht importeren` chevron → `/settings/import`.

- [ ] **Step 3: Contracts** — title `t('contracten')`; meta composer `contractsSummary(5, 1)`; `List card` margin-top 16 of five `.row.two` rows with `Tile` (zap/potjes, shield/verzekeringen, chat/abonnementen, globe/abonnementen, shield/vervoer), name (+ tight chip `loopt af 1 mrt` on Energie), l2 texts from the markup (composers `perMonthNotice(145, 30)`, `switchWindow`, `endsNotice`, `t('maandelijks-opzegbaar')`, `endsOn`), chevrons → sheet `contract`; secondary button margin-top 20 `t('contract-toevoegen')` → sheet `contract`.

- [ ] **Step 4: Visual loop, drift, commit** — three ids → `done`; `-g "plan-wishlist|plan-liabilities|plan-contracts"`; `35 of 61 done`.
```powershell
git add app src tools/design-sync/tests/routes.json
git commit -m "D2: wishlist, outstanding liabilities, contracts"
```

---

### Task 10: Insights overview, Category, Leaks, Health

**Files:**
- Create: `src/screens/Insights.tsx`, `InsightsCategory.tsx`, `InsightsLeaks.tsx`, `InsightsHealth.tsx`
- Modify: `app/(tabs)/insights/index.tsx`, `category/[id].tsx`, `leaks.tsx`, `health.tsx`, `routes.json` (`insights`, `insights-category`, `insights-leaks`, `insights-health` → `done`)

References: `4-insights-settings.html` 1–72; `renderInsights()`.

- [ ] **Step 1: Overview** — header title `t('inzicht')`; `CycleSelector` (`24 aug – 23 sep` via composer `cycleRange`); `Card` margin-top 12 padding 14 16: kv `<b>Variabel deze periode</b>` / `MoneyText l whole` 642, meta line: `over` chip sm `+ € 120` + ink-2 `t('ten-opzichte-van-vorige-periode')`; `SectionHeader` `t('gepland-vs-werkelijk')` + link `t('alles')` → `/insights/category/boodschappen`; `Card` padding 6 16 of seven `BarPair`s (planned = limit/max, actual = spent/max, over when spent > limit, amount `<b>€ 312</b> van € 480`); `SectionHeader` `t('boodschappen')` + link → `/insights/groceries`; `Donut` (centre `€ 312` / `7 bonnen`) with legend; meta margin-top 12 `t('lidl-eur-2-14-ah-eur-2-47-jumbo-eur-2-31-gemiddeld-per-artikel')`; `SectionHeader` `t('online-aankopen')` + link `t('e-mail')` → `/settings/mail`; `OnlineShare` (`<b>€ 209</b> via e-mail herkend`, `33 % van variabel`, progress 33 % kleding, `bol.com € 103 · Thuisbezorgd € 62 · Coolblue € 44`); `SectionHeader` `t('lekken')` + link → `/insights/leaks`; `List card` of three leak rows (`Avatar` initials with the LEAKC colour cycle koffie/bezorgd/uiteten/kleding/vervoer, name, meta, `Sparkline` 80×28, `MoneyText whole`); `SectionHeader` `t('waar-ging-het-geld-heen')` + link `t('vergelijk')` → `/insights/compare`; `Narration` (15 px, text id for the three-sentence paragraph, link `t('stijgers-en-dalers')` → `/insights/movers`); `SectionHeader` `t('gezondheid')` + link → `/insights/health`; `HealthFigure` (6 % ↑ spaarquote/inkomen, 0,4 mnd ↑ buffer/sparen, 75 % → vaste lasten/wonen, 18 % ↓ discretionair/uiteten — note the prototype gives the ↓ arrow the `up` class, i.e. fine colours; reproduce that).

- [ ] **Step 2: Category** — header `back` `t('inzicht')`; title `Boodschappen` (category label by `[id]`); kv `MoneyText l whole` 312 / meta composer `thisPeriodDays(21, 31)`; `CycleBars` (values, max 620, current index 11, colour boodschappen, median 540, reference 420 `Nibud € 420`); `small ink-2` row `okt '25` / `sep '26`; meta margin-top 8 `t('doorgetrokken-lijn-jouw-mediaan-eur-540-gestippeld-nibud-eur-420')`; `SectionHeader` `t('winkels-deze-periode')` + `List card` rows (Albert Heijn `5 bezoeken` 168,20; Lidl `4 bezoeken` 112,45; Jumbo `1 bezoek` 31,35; composer `visits(n)`).

- [ ] **Step 3: Leaks** — title `t('lekken')`; paragraph ink-2 margin-top 8 `t('kleine-vaak-terugkerende-uitgaven-samen-eur-214-deze-periode')`; `List card` margin-top 16 of five leak rows.

- [ ] **Step 4: Health** — title `t('gezondheid')`; four `HealthBlock`s (values/labels/meanings from `HEALTH` in `7-js.html`, series, colours inkomen/sparen/wonen/uiteten; `→` gets `flat`, others `up`).

- [ ] **Step 5: Visual loop, drift, commit** — four ids → `done`; `-g "^insights ·|insights-category|insights-leaks|insights-health"`; `39 of 61 done`.
```powershell
git add app src tools/design-sync/tests/routes.json
git commit -m "D2: Insights overview, category chart, leaks, health"
```

---

### Task 11: Groceries tree, Subcategory, Product, Movers, Compare

**Files:**
- Create: `src/screens/InsightsGroceries.tsx`, `InsightsSubcategory.tsx`, `InsightsProduct.tsx`, `InsightsMovers.tsx`, `InsightsCompare.tsx`
- Modify: `app/(tabs)/insights/groceries/index.tsx`, `groceries/[sub]/index.tsx`, `groceries/[sub]/[product].tsx`, `movers.tsx`, `compare.tsx`, `routes.json` (`insights-groceries`, `insights-subcategory`, `insights-product`, `insights-movers`, `insights-compare` → `done`)

References: `4c-extra-screens.html` 1–87; `7b-extra-js.html`.

- [ ] **Step 1: Groceries** — header `back` `t('inzicht')`; kv title `Boodschappen` / meta `24 aug – 23 sep`; kv `MoneyText l whole` 312 / fine chip sm composer `ofLimitOnTrack(480)` → `van € 480 · op schema`; `CoverageBar` (`t('met-bon')`, 78 %, boodschappen, `€ 69 zonder bon · scan of koppel bonnen om alles te zien`, `van de uitgaven`); `SectionHeader` `t('subcategorieen')` + link `t('stijgers')` → `/insights/movers`; `List card` of nine `RankedRow`s (share `BarShare` pct×7 %, `pct %` label, tight chip `discretionair` on Snacks & zoet/Dranken/Kant-en-klaar, amount whole, delta tone) → `/insights/groceries/fruit`, plus the `Zonder bon` row (muted, ink-3 share, `€ 69` ink-2, no chevron); `SectionHeader` `t('mandje-vergelijken')` + `BasketCompare` (intro `t('je-30-vaste-boodschappen-tegen-de-laatste-prijs-per-winkel')`, Lidl 83 % 58,40; Jumbo 70 % 61,95; Albert Heijn 90 % 66,20; coverage composer `coverage(pct)`).

- [ ] **Step 2: Subcategory** — header `back` `Boodschappen`; kv title `Fruit` / meta range; kv `MoneyText l` 41,80 / meta `13 % van boodschappen · 9 bezoeken`; chips margin-top 12: fine sm `+ € 6,10 vs vorige periode`, default sm `mediaan 6 periodes € 37`; `SectionHeader` `t('producten')` + `List card` of five `RankedRow`s with `Avatar` (two-letter upper initials, boodschappen), sub composer `boughtTimes(n)` → `6× gekocht`, amount (cents), delta (`nieuw` flat) → `/insights/groceries/fruit/banaan`; paragraph meta ink-2 margin-top 12 `t('merk-en-verpakking-zijn-samengevoegd-…')`.

- [ ] **Step 3: Product** — header `back` `Fruit`; kv title `Banaan` / category chip sm `Fruit`; kv `MoneyText l` 14,20 / fine chip sm `+ € 3,10 vs vorige periode · stijgend`; `Card` margin-top 16 padding 14 16: meta `t('per-periode-12-periodes')` margin-bottom 6 + `Sparkline` 340×60 full width (productSeries, boodschappen); `SectionHeader` `t('patroon')` + `Card` padding 4 16 of five `KvRow`s min-height 44 (`Gekocht` / `6× deze periode · meestal zaterdag`, `Per keer` / `1,1 kg · € 2,37`, `Kiloprijs nu` / `MoneyText` 2,15, `Kiloprijs 6 periodes geleden` / `€ 1,89 · + 14 %`, `Vorig jaar deze maand` / `€ 11,40`); `SectionHeader` `t('per-winkel')` + `Card` padding 4 16 of three `BarPair`s without planned bar (Lidl 100 % `<b>€ 1,99</b> /kg` boodschappen; Jumbo 92 % vers; Albert Heijn 85 % vervoer); text button margin-top 20 `t('product-of-subcategorie-corrigeren')` → sheet `item-edit`.

- [ ] **Step 4: Movers** — title `t('stijgers-en-dalers')`; meta composer `rangeVsPrevious`; `SectionHeader` `t('meer-uitgegeven')` + `List card` of four `MoverRow`s; `SectionHeader` `t('minder-uitgegeven')` + three.

- [ ] **Step 5: Compare** — title `t('periodes-vergelijken')`; `Segmented` margin-top 12 (`t('vorige-periode')`, `t('zelfde-maand-vorig-jaar')`, `t('mediaan-6')`); `Card` margin-top 16 padding 10 16 8 with `Table` head `[t('categorie'), '24 aug – 23 sep', '24 jul – 23 aug', t('verschil')]`, rows from `buildCompare` (b column ink-2, delta toned), total row bold; `SectionHeader` `t('waar-ging-het-geld-heen')` + `Narration` (tool chip `opgezocht: periodeoverzicht, stijgers, patronen`, the long paragraph id, 16 px).

- [ ] **Step 6: Visual loop, drift, commit** — five ids → `done`; `-g "insights-groceries|insights-subcategory|insights-product|insights-movers|insights-compare"`; `44 of 61 done`.
```powershell
git add app src tools/design-sync/tests/routes.json
git commit -m "D2: groceries tree, subcategory, product, movers, compare"
```

---

### Task 12: Stage exit — full visual run, PR

- [ ] **Step 1: Full run** — `npx playwright test -c tools/design-sync/playwright.config.ts` → 132 passed (44 × 3), 51 skipped. `npm test`, `npm run typecheck`, `npm run drift` green (`44 of 61 screens done`).
- [ ] **Step 2: Dark smoke** — `?demo=1&theme=dark` on `/plan` and `/insights`; fix any component that hardcodes light-only assumptions.
- [ ] **Step 3: RTL smoke** — `?demo=1&lang=ar` on `/insights` and `/plan/budgets`: charts stay LTR, tables and bar-shares mirror; compare with `ar/insights.png` and `ar/plan-budgets.png` diffs from the report.
- [ ] **Step 4: PR** — "D2: Plan and Insights (24 screens)". List the ids, paste drift and visual summaries, and list design-change requests raised (current-bar gradient second stop token; any string ids that were missing and added through the prototype).

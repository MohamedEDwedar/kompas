# Kompas Stage D1 — Today, Transactions, Scan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The 20 screens of the Vandaag, Transacties and Scan groups render the demo dataset pixel-close to their reference images in EN, NL and AR, built from one code component per prototype component.

**Architecture:** Components in `src/components/` mirror the prototype's `data-component` elements and take only tokens and string ids. Screens under `app/` compose them and read data through TanStack Query hooks in `src/hooks/`, which call repositories in `src/data/repos/` and the engine. Sheets and dialogs are rendered by one `Sheet`/`Dialog` container controlled by a small zustand `useOverlay` store. All 20 routes are switched to `done` in `routes.json` as they pass the visual test.

**Tech Stack:** Expo + expo-router, react-native-svg for icons and the hero bar, @tanstack/react-query, zustand, drizzle-orm, expo-camera (native only), @testing-library/react-native, Playwright visual test from `tools/design-sync/`.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §4 and §6 (Stage D1); `kompas-ui-spec.md` §4 (components) and §5.1–§5.12, §5.34, §5.48; prototype parts `1-head.html` (CSS), `2-shell.html`, `3-scan-plan.html` lines 1–78, `4-insights-settings.html` lines 73–140, `4b-extra-screens.html` lines 1–152, `4c-extra-screens.html` lines 88–110, `5-sheets.html`, `5b-extra-sheets.html`, `7-js.html`.

## Global Constraints

- Stage 0 is complete: `t()`, `tr()`, composers, `useTheme()`, `categoryColor()`, `statusColor()`, `formatCents()`, `splitCents()`, `useClock()`, `getDb()`, the demo fixture and `cycleFor()`/`safeToSpend()`/`paceStatus()` exist with the signatures in the Stage 0 plan.
- No hex/rgb literals outside `theme/`; no inline user-facing text (drift check). White on the hero and FAB is `color['on-brand']`.
- Pixel budget: every screen must be within `KOMPAS_DIFF` (2 %) of `design/reference/<lang>/<id>.png` at 412 × 915, light theme, in `en`, `nl`, `ar`. Do not lower the threshold per screen; if fonts alone push a screen over, raise `KOMPAS_DIFF` once in `tools/design-sync/README.md` with a note, never above 0.04.
- Layout values come from the prototype CSS quoted in each task; spacing/radius/size tokens from `theme/tokens.ts` (`space`, `radius`, `size`, `text`, `shadow`).
- Arabic mirrors layout (`direction: 'rtl'` from AppProviders; use `start`/`end` margins, `flexDirection: 'row'` reverses automatically). Amounts, dates and IBANs are wrapped in `MoneyText`/`LtrText` which force `direction: 'ltr'`.
- Commit after every task with the attribution lines from the session's system reminder.
- `routes.json` status flips to `done` only after the visual test passes for that id in all three languages.

## File structure created by this stage

```
tools/design-sync/gen-icons.mjs            extracts <symbol> paths from prototype → src/components/icons.gen.ts
src/components/icons.gen.ts                generated icon path data (33 ids)
src/components/Icon.tsx                    <Icon name size color/>
src/components/primitives/Txt.tsx          text with token styles + Arabic font family
src/components/primitives/LtrText.tsx      never-mirrored text (amounts, dates, IBAN)
src/components/primitives/Pressable.tsx    row/button press wrapper with 120 ms opacity
src/components/MoneyText.tsx · Chip.tsx · Avatar.tsx · Tile.tsx · Card.tsx · Button.tsx
src/components/HeroNumber.tsx · PaceRuler.tsx · Banner.tsx · EmptyState.tsx · SectionHeader.tsx
src/components/ListRow.tsx · TransactionRow.tsx · ReceiptItemRow.tsx · AlertRow.tsx · ReviewCard.tsx
src/components/QuickAction.tsx · SyncStatus.tsx · ScreenHeader.tsx · IconButton.tsx · SearchField.tsx · Segmented.tsx
src/components/TabBar.tsx · Sheet.tsx · Dialog.tsx · Toast.tsx · AmountInput.tsx · Verdict.tsx · Switch.tsx
src/components/sheets/HeroExplain.tsx · Check.tsx · Wish.tsx · Cash.tsx · Accounts.tsx · IncomeEdit.tsx · CategoryPicker.tsx · LinkReceipt.tsx · ItemEdit.tsx
src/state/overlay.ts                       useOverlay: open sheet/dialog/toast
src/data/repos/{accounts,transactions,budgets,commitments,receipts,alerts,settings,plan}.ts
src/hooks/useToday.ts · useTransactions.ts · useTransaction.ts · useReceipt.ts · useInbox.ts · useChat.ts · useReview.ts
app/(tabs)/_layout.tsx                     custom tabBar
app/(tabs)/index.tsx                       Today (5 states)
app/(tabs)/transactions/index.tsx · [id].tsx
app/receipts/[id].tsx · app/purchases/[id].tsx
app/(tabs)/scan/index.tsx · review/[id].tsx
app/inbox.tsx · app/chat.tsx · app/review.tsx
```

---

### Task 1: Icons from the prototype

**Files:**
- Create: `tools/design-sync/gen-icons.mjs`, `src/components/icons.gen.ts` (generated), `src/components/Icon.tsx`, `src/components/__tests__/Icon.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export type IconName = 'bell' | 'chat' | 'settings' | 'sun' | 'tx' | 'plan' | 'insight' | 'plus' | 'chev-r' | 'chev-l' | 'chev-d' | 'receipt' | 'search' | 'check' | 'x' | 'image' | 'zap' | 'scale' | 'bookmark' | 'cash' | 'send' | 'inbox' | 'camera' | 'file' | 'trash' | 'bank' | 'copy' | 'star' | 'globe' | 'shield' | 'upload' | 'activity' | 'kompas';
  export const ICONS: Record<IconName, { viewBox: string; body: string }>; // body = inner SVG markup (paths, circles, lines)
  export function Icon(props: { name: IconName; size?: number; color?: string; strokeWidth?: number; style?: ViewStyle }): JSX.Element;
  ```

- [ ] **Step 1: Write the generator**

`tools/design-sync/gen-icons.mjs`:
```js
#!/usr/bin/env node
// Extracts every <symbol id="i-…"> from prototype/parts/2-shell.html into src/components/icons.gen.ts.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = fs.readFileSync(path.join(root, 'prototype/parts/2-shell.html'), 'utf8');
const out = {};
for (const m of src.matchAll(/<symbol id="i-([a-z-]+)"([^>]*)>([\s\S]*?)<\/symbol>/g)) {
  const viewBox = /viewBox="([^"]+)"/.exec(m[2])?.[1] ?? '0 0 24 24';
  out[m[1]] = { viewBox, body: m[3].trim().replace(/\s+/g, ' ') };
}
const names = Object.keys(out);
const ts = `// GENERATED by tools/design-sync/gen-icons.mjs from prototype/parts/2-shell.html. Do not edit.\n` +
  `export type IconName = ${names.map((n) => `'${n}'`).join(' | ')};\n` +
  `export const ICONS: Record<IconName, { viewBox: string; body: string }> = ${JSON.stringify(out, null, 2)};\n`;
fs.writeFileSync(path.join(root, 'src/components/icons.gen.ts'), ts);
console.log(`${names.length} icons written`);
```

Run: `node tools/design-sync/gen-icons.mjs` → Expected: `33 icons written`. Add the command to the "Regenerate after a prototype change" list in `tools/design-sync/README.md`.

- [ ] **Step 2: Write the failing test**

`src/components/__tests__/Icon.test.tsx`:
```tsx
import { render } from '@testing-library/react-native';
import { Icon } from '../Icon';
import { ICONS } from '../icons.gen';
test('all 33 prototype icons exist', () => { expect(Object.keys(ICONS)).toHaveLength(33); expect(ICONS.bell.viewBox).toBe('0 0 24 24'); });
test('renders an svg with the requested size', () => {
  const { getByTestId } = render(<Icon name="bell" size={20} color="#000" />); // eslint-disable-line design
  expect(getByTestId('icon-bell').props.width).toBe(20);
});
```

- [ ] **Step 3: Implement `Icon`**

The prototype's symbols are Lucide outlines: `fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"` (see the `.i` rule in `1-head.html`; tab icons use `stroke-width:2` when active, FAB `2.25`). Render the body with `SvgXml`:

```tsx
import { SvgXml } from 'react-native-svg';
import type { ViewStyle } from 'react-native';
import { ICONS, type IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';

export function Icon({ name, size = 20, color, strokeWidth = 1.75, style }: { name: IconName; size?: number; color?: string; strokeWidth?: number; style?: ViewStyle }) {
  const { color: c } = useTheme();
  const { viewBox, body } = ICONS[name];
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none" stroke="${color ?? c['ink-2']}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return <SvgXml testID={`icon-${name}`} xml={xml} width={size} height={size} style={style} />;
}
```

- [ ] **Step 4: Run tests, commit**

Run: `npx jest src/components/__tests__/Icon` → pass.
```powershell
git add tools/design-sync/gen-icons.mjs tools/design-sync/README.md src/components/icons.gen.ts src/components/Icon.tsx src/components/__tests__/Icon.test.tsx
git commit -m "D1: icon set generated from the prototype"
```

---

### Task 2: Text primitives, MoneyText, Chip, Avatar, Tile, Card, Button

**Files:**
- Create: `src/components/primitives/Txt.tsx`, `src/components/primitives/LtrText.tsx`, `src/components/primitives/Pressable.tsx`, `src/components/MoneyText.tsx`, `src/components/Chip.tsx`, `src/components/Avatar.tsx`, `src/components/Tile.tsx`, `src/components/Card.tsx`, `src/components/Button.tsx`, `src/components/__tests__/primitives.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  // Txt: text with a token style; picks IBM Plex Sans Arabic when lang === 'ar'
  export function Txt(p: { style?: keyof typeof text; color?: string; weight?: '400' | '500' | '600' | '700'; numeric?: boolean; children: ReactNode; textStyle?: TextStyle; numberOfLines?: number; testID?: string }): JSX.Element;
  export function LtrText(p: TxtProps): JSX.Element;         // same, with direction:'ltr' and writingDirection 'ltr'
  export function Press(p: PressableProps & { children: ReactNode }): JSX.Element; // opacity 0.6 while pressed, no ripple
  // MoneyText (UI spec §4)
  export function MoneyText(p: { cents: number; size?: 'hero' | 'l' | 'm' | 'meta'; sign?: 'none' | 'plus' | 'auto'; whole?: boolean; color?: string; testID?: string }): JSX.Element;
  // Chip: 28 px, radius chip; sm = 22 px
  export function Chip(p: { label: string; variant?: 'default' | 'category' | 'status' | 'count' | 'filter'; categoryKey?: string; status?: 'fine' | 'tight' | 'over'; sm?: boolean; icon?: IconName; pressed?: boolean; onPress?: () => void }): JSX.Element;
  export function Avatar(p: { initials: string; categoryKey?: string | null; income?: boolean }): JSX.Element; // 40 px, radius 13, 14 % tint
  export function Tile(p: { icon: IconName; color: string }): JSX.Element;     // 36 px, radius tile, 14 % tint
  export function Card(p: { children: ReactNode; style?: ViewStyle; padded?: boolean }): JSX.Element; // sheet bg, radius card, shadow card, padding 4/16
  export function Button(p: { label: string; variant?: 'primary' | 'secondary' | 'text' | 'danger'; onPress?: () => void; icon?: IconName; style?: ViewStyle; small?: boolean; autoWidth?: boolean }): JSX.Element;
  export function initials(name: string): string;   // prototype: strip after '·' or ',', first letters of first two words, upper-case
  export function tint(hex: string, alpha: number): string; // rgba() from a token hex — lives in src/lib/theme.ts
  ```

- [ ] **Step 1: Write the failing tests**

```tsx
import { render } from '@testing-library/react-native';
import { MoneyText } from '../MoneyText';
import { Chip } from '../Chip';
import { initials } from '../Avatar';
import { tint } from '@/lib/theme';

test('MoneyText hero splits cents at 26px', () => {
  const { getByTestId } = render(<MoneyText cents={41230} size="hero" testID="m" />);
  expect(getByTestId('m-euros').props.children).toBe('€ 412,');
  expect(getByTestId('m-cents').props.children).toBe('30');
});
test('MoneyText is never mirrored', () => {
  const { getByTestId } = render(<MoneyText cents={100} testID="m" />);
  expect(getByTestId('m').props.style).toEqual(expect.objectContaining({ direction: 'ltr' }));
});
test('initials', () => { expect(initials('Huur · Woningstichting')).toBe('H'); expect(initials('Albert Heijn')).toBe('AH'); expect(initials('bol.com')).toBe('B'); });
test('tint', () => { expect(tint('#1F9D6A', 0.14)).toBe('rgba(31,157,106,0.14)'); });
test('status chip uses status colours', () => {
  const { getByText } = render(<Chip label="op schema" variant="status" status="fine" />);
  expect(getByText('op schema')).toBeTruthy();
});
```

- [ ] **Step 2: Run it** → `npx jest src/components/__tests__/primitives` → FAIL.

- [ ] **Step 3: Implement**

Add to `src/lib/theme.ts`:
```ts
export function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
export function fontFamily(lang: Lang, weight: '400' | '500' | '600' | '700'): string {
  const base = lang === 'ar' ? 'IBMPlexSansArabic' : 'IBMPlexSans';
  return `${base}_${weight}${{ '400': 'Regular', '500': 'Medium', '600': 'SemiBold', '700': 'Bold' }[weight]}`;
}
```
(Load the 700 weights in `AppProviders` too; `useFonts` keys must match these names.)

`src/components/primitives/Txt.tsx`:
```tsx
import { Text, type TextStyle, type TextProps } from 'react-native';
import type { ReactNode } from 'react';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';
import { text } from '@theme';

export interface TxtProps extends TextProps { style?: keyof typeof text; color?: string; weight?: '400' | '500' | '600' | '700'; numeric?: boolean; textStyle?: TextStyle; children?: ReactNode }
export function Txt({ style = 'body', color, weight, numeric, textStyle, children, ...rest }: TxtProps) {
  const lang = useSession((s) => s.lang);
  const { color: c } = useTheme();
  const t = text[style];
  const w = weight ?? t.fontWeight;
  return (
    <Text {...rest} style={[{ fontSize: t.fontSize, lineHeight: t.lineHeight, letterSpacing: t.letterSpacing, fontFamily: fontFamily(lang, w), color: color ?? c.ink }, numeric && { fontVariant: ['tabular-nums', 'lining-nums'] }, textStyle]}>
      {children}
    </Text>
  );
}
```

`src/components/primitives/LtrText.tsx`:
```tsx
import { Txt, type TxtProps } from './Txt';
export function LtrText(p: TxtProps) {
  return <Txt {...p} numeric textStyle={[{ direction: 'ltr', writingDirection: 'ltr' }, p.textStyle]} />;
}
```

`src/components/primitives/Pressable.tsx`:
```tsx
import { Pressable, type PressableProps } from 'react-native';
export function Press({ style, children, ...rest }: PressableProps) {
  return <Pressable {...rest} style={(s) => [typeof style === 'function' ? style(s) : style, s.pressed && { opacity: 0.6 }]}>{children}</Pressable>;
}
```

`src/components/MoneyText.tsx` (hero: 44/48 600, cents 26 px 500 on the same baseline; l: 28/32 600; m: 16/24 500; meta: 14/20 400):
```tsx
import { View } from 'react-native';
import { LtrText } from './primitives/LtrText';
import { formatCents, splitCents } from '@/lib/money';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';

const SIZE = { hero: 'hero', l: 'amount-l', m: 'amount', meta: 'meta' } as const;
export function MoneyText({ cents, size = 'm', sign = 'none', whole, color, testID }: { cents: number; size?: keyof typeof SIZE; sign?: 'none' | 'plus' | 'auto'; whole?: boolean; color?: string; testID?: string }) {
  const lang = useSession((s) => s.lang);
  const { color: c } = useTheme();
  if (size === 'hero' && !whole) {
    const { euros, cents: cc } = splitCents(Math.abs(cents));
    const neg = cents < 0 ? '− ' : '';
    return (
      <View testID={testID} style={{ flexDirection: 'row', alignItems: 'baseline', direction: 'ltr' }}>
        <LtrText style="hero" color={color ?? c['on-brand']} testID={testID && `${testID}-euros`}>{neg + euros}</LtrText>
        <LtrText style="hero" color={color ?? c['on-brand']} testID={testID && `${testID}-cents`} textStyle={{ fontSize: 26, fontFamily: fontFamily(lang, '500') }}>{cc}</LtrText>
      </View>
    );
  }
  return <LtrText testID={testID} style={SIZE[size]} color={color} textStyle={{ direction: 'ltr' }}>{formatCents(cents, { sign, whole })}</LtrText>;
}
```

`src/components/Chip.tsx` (CSS `.chip` lines 201–209 of `1-head.html`: height `size.chip` 28, padding 0 10, radius `radius.chip`, 12/16 500, bg `paper`, text `ink-2`; `.cat`: colour on 12 % tint; `.sm`: height 22, padding 0 7; `.fine/.tight/.over`: status bg + fg; `.count`: brand on brand-soft, height 34, padding 0 14, 14 px, gap 6; `.filter`: height 34, 14 px, padding 0 12, sheet bg, rule border, ink; pressed filter: brand border/soft bg/brand text):
```tsx
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon, type IconName } from './Icon';
import { useTheme, categoryColor, statusColor, tint } from '@/lib/theme';

export function Chip({ label, variant = 'default', categoryKey, status, sm, icon, pressed, onPress }: { label: string; variant?: 'default' | 'category' | 'status' | 'count' | 'filter'; categoryKey?: string; status?: 'fine' | 'tight' | 'over'; sm?: boolean; icon?: IconName; pressed?: boolean; onPress?: () => void }) {
  const { color, radius, size } = useTheme();
  let bg = color.paper, fg = color['ink-2'], border = 'transparent', h = sm ? 22 : size.chip, px = sm ? 7 : 10, fs = 12, lh = 16;
  if (variant === 'category' && categoryKey) { fg = categoryColor(categoryKey); bg = tint(fg, 0.12); }
  if (variant === 'status' && status) { ({ fg, bg } = statusColor(status)); }
  if (variant === 'count') { fg = color.brand; bg = color['brand-soft']; h = 34; px = 14; fs = 14; lh = 20; }
  if (variant === 'filter') { h = 34; px = 12; fs = 14; lh = 20; bg = pressed ? color['brand-soft'] : color.sheet; border = pressed ? color.brand : color.rule; fg = pressed ? color.brand : color.ink; }
  const body = (
    <View style={{ height: h, paddingHorizontal: px, borderRadius: radius.chip, backgroundColor: bg, borderWidth: 1, borderColor: border, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
      {icon && <Icon name={icon} size={16} color={fg} />}
      <Txt style="small" weight="500" color={fg} textStyle={{ fontSize: fs, lineHeight: lh }} numberOfLines={1}>{label}</Txt>
    </View>
  );
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}
```

`src/components/Avatar.tsx` (`.avatar`: 40 px, radius 13, 600 13px, letter-spacing .02em, colour = category or ink-2 on 14 % tint; `.income`: white on `category.inkomen`):
```tsx
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme, categoryColor, tint } from '@/lib/theme';
export function initials(name: string): string {
  return name.replace(/[·,].*$/, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}
export function Avatar({ initials: text, categoryKey, income }: { initials: string; categoryKey?: string | null; income?: boolean }) {
  const { color, size } = useTheme();
  const fg = income ? color['on-brand'] : categoryKey ? categoryColor(categoryKey) : color['ink-2'];
  const bg = income ? categoryColor('inkomen') : tint(categoryKey ? categoryColor(categoryKey) : color['ink-2'], 0.14);
  return (
    <View style={{ width: size.avatar, height: size.avatar, borderRadius: 13, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Txt style="small" weight="600" color={fg} textStyle={{ fontSize: 13, lineHeight: 13, letterSpacing: 0.26 }}>{text}</Txt>
    </View>
  );
}
```

`Tile` (`.tile`: `size.tile` 36, `radius.tile`, icon colour on 14 % tint), `Card` (`.card`: `color.sheet`, `radius.card`, `shadow.card` → RN `shadowColor/shadowOffset/shadowOpacity/shadowRadius` from the first shadow entry plus `elevation: 2`; on web set `boxShadow` via `style` string built from both entries), `Button` (`.btn`: height `size.button` 48, `radius.button`, padding 0 20, 600 16/24, full width; `primary`: brand→brand-deep gradient (use `LinearGradient` from `expo-linear-gradient`, install it) + `shadow.button`, white text; `secondary`: brand on brand-soft; `text`: brand, auto width, padding 0 8, weight 500; `danger`: over) follow the same pattern. `Card` and `Button` take `testID`.

- [ ] **Step 4: Run tests, commit**

Run: `npx jest src/components` → pass. `npm run drift` → `no drift` (the `#000` in the test is on a line with `eslint-disable-line design`).
```powershell
git add src/components src/lib/theme.ts src/components/AppProviders.tsx package.json package-lock.json
git commit -m "D1: text primitives, MoneyText, Chip, Avatar, Tile, Card, Button"
```

---

### Task 3: HeroNumber, PaceRuler, Banner, EmptyState, SectionHeader, SyncStatus, header chrome

**Files:**
- Create: `src/components/HeroNumber.tsx`, `PaceRuler.tsx`, `Banner.tsx`, `EmptyState.tsx`, `SectionHeader.tsx`, `SyncStatus.tsx`, `ScreenHeader.tsx`, `IconButton.tsx`, `src/components/__tests__/hero-ruler.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export function HeroNumber(p: { safeCents: number | null; meta: string; metaLink?: { label: string; onPress: () => void }; progress?: { fraction: number; tick: number; start: string; middle: string; end: string }; negative?: boolean; onPress?: () => void }): JSX.Element;
  export function PaceRuler(p: { categoryKey: string; label: string; spentCents: number; limitCents: number; status: 'fine' | 'tight' | 'over'; elapsed: number; compact?: boolean; onPress?: () => void }): JSX.Element;
  export function Banner(p: { title: string; sub?: string; tone?: 'brand' | 'tight' | 'over'; actions: { label: string; onPress: () => void; muted?: boolean }[] }): JSX.Element;
  export function EmptyState(p: { icon: IconName; text: string; action?: { label: string; onPress: () => void }; paddingTop?: number }): JSX.Element;
  export function SectionHeader(p: { title: string; link?: { label: string; onPress: () => void }; first?: boolean }): JSX.Element;
  export function SyncStatus(p: { state: 'ok' | 'syncing' | 'stale' | 'error' | 'never'; text: string }): JSX.Element;
  export function ScreenHeader(p: { title?: string; sync?: ReactNode; icons?: { name: IconName; onPress: () => void; count?: number; label: string }[]; back?: { label: string; onPress: () => void }; right?: ReactNode }): JSX.Element;
  export function IconButton(p: { name: IconName; onPress: () => void; count?: number; label: string }): JSX.Element;
  ```

- [ ] **Step 1: Write the failing tests**

```tsx
import { render } from '@testing-library/react-native';
import { PaceRuler } from '../PaceRuler';
import { HeroNumber } from '../HeroNumber';
test('ruler fill width follows spent/limit and clamps at 100 % when over', () => {
  const { getByTestId } = render(<PaceRuler categoryKey="uiteten" label="Uit eten" spentCents={9600} limitCents={9000} status="over" elapsed={0.677} />);
  expect(getByTestId('ruler-fill').props.style).toEqual(expect.objectContaining({ width: '100%' }));
  expect(getByTestId('ruler-over')).toBeTruthy();
});
test('ruler tick sits at the elapsed fraction', () => {
  const { getByTestId } = render(<PaceRuler categoryKey="boodschappen" label="Boodschappen" spentCents={31200} limitCents={48000} status="fine" elapsed={0.677} />);
  expect(getByTestId('ruler-tick').props.style).toEqual(expect.objectContaining({ left: '67.7%' }));
});
test('hero shows an em dash when there is no figure', () => {
  const { getByText } = render(<HeroNumber safeCents={null} meta="x" />);
  expect(getByText('—')).toBeTruthy();
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`PaceRuler` from `.ruler` (lines 185–198): block, padding 10 vertical; top row: label with a 10 px square swatch (radius 3) in the category colour, gap 8, weight 500; right: `MoneyText whole` spent (ink, 500) + " " + `tr('van')` + limit (ink-2, 400) in `meta`; when over, a pill `+ € 32` (over on over-bg, 13 px 600, padding 1 6, radius 6, margin-start 6). Track: height 8, radius 4, bg = 14 % tint of category colour (over: `over-bg`), margin-top 8; fill: category colour (tight: `color.tight`, over: `color.over` at 100 %); tick: 2 px wide, top −4 bottom −4, radius 1, `ink`, at `elapsed * 100 %`. Compact hides the label.

```tsx
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { MoneyText } from './MoneyText';
import { Press } from './primitives/Pressable';
import { useTheme, categoryColor, statusColor, tint } from '@/lib/theme';
import { tr } from '@/i18n';
import { formatCents } from '@/lib/money';

export function PaceRuler({ categoryKey, label, spentCents, limitCents, status, elapsed, compact, onPress }: { categoryKey: string; label: string; spentCents: number; limitCents: number; status: 'fine' | 'tight' | 'over'; elapsed: number; compact?: boolean; onPress?: () => void }) {
  const { color } = useTheme();
  const cat = categoryColor(categoryKey);
  const pct = status === 'over' ? 100 : Math.min(100, (spentCents / limitCents) * 100);
  const fill = status === 'fine' ? cat : statusColor(status).fg;
  const track = status === 'over' ? statusColor('over').bg : tint(cat, 0.14);
  return (
    <Press onPress={onPress} style={{ paddingVertical: 10 }} accessibilityLabel={`${label}, ${formatCents(spentCents, { whole: true })} ${tr('van')} ${formatCents(limitCents, { whole: true })}`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        {!compact && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: cat }} /><Txt weight="500">{label}</Txt></View>}
        <View style={{ flexDirection: 'row', alignItems: 'center', direction: 'ltr' }}>
          <MoneyText cents={spentCents} size="meta" whole color={color.ink} />
          <Txt style="meta" color={color['ink-2']}>{` ${tr('van')} `}</Txt>
          <MoneyText cents={limitCents} size="meta" whole color={color['ink-2']} />
          {status === 'over' && <View testID="ruler-over" style={{ marginStart: 6, backgroundColor: statusColor('over').bg, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 }}><Txt style="small" weight="600" color={statusColor('over').fg} textStyle={{ fontSize: 13, lineHeight: 18 }}>{`+ ${formatCents(spentCents - limitCents, { whole: true })}`}</Txt></View>}
        </View>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: track, marginTop: 8 }}>
        <View testID="ruler-fill" style={{ position: 'absolute', start: 0, top: 0, bottom: 0, width: `${pct}%`, borderRadius: 4, backgroundColor: fill }} />
        <View testID="ruler-tick" style={{ position: 'absolute', top: -4, bottom: -4, width: 2, borderRadius: 1, backgroundColor: color.ink, left: `${(elapsed * 100).toFixed(1)}%` }} />
      </View>
    </Press>
  );
}
```
(The tick uses `left` on purpose: in RTL the bar mirrors as a whole, so the fraction is measured from the visual start; verify against `ar/today.png`. If the reference shows the tick from the right edge, switch to `start`.)

`HeroNumber` from `.hero` (lines 157–168): margin-top 12, padding 20/20/18, `radius.hero`, gradient 135° `hero-1 → hero-2` (`expo-linear-gradient`), overflow hidden, plus a 220 px radial glow circle at end −60 / top −70 (`hero-glow` at 45 % opacity, draw with `react-native-svg` `RadialGradient`), `shadow.hero`. Label 14 px white 78 %; number = `MoneyText size="hero"`; meta 14 px white 85 % margin-top 4; bar: height 6 radius 3 bg white 22 %, fill white, knob 14 px white with a 3 px 30 % ring at `tick`; foot: 12 px white 75 % three spans spaced between, margin-top 8. `negative`: gradient `#8E1F1A → over` — add a token: this hex is not in `theme/`; use `color.over` for both stops mixed with `color['brand-deep']`? No: the design change path applies. Use `color['over']` → `color['over']` gradient for now and file the missing `hero-negative-1` token as a prototype change in the PR description (AGENTS.md §5). `safeCents === null` renders `—` in white 50 % at hero size; `metaLink` renders an underlined white link line.

`Banner` (`.banner` 243–247): sheet bg, radius 14, padding 12 14, row, gap 12, margin-top 12, `shadow.card`, start border 4 px brand (tight/over tones; over also uses `over-bg` background). Title weight 500; sub 13/18 ink-2. Actions are `Button variant="text"` with padding 0 (muted → ink-2).

`EmptyState` (318–320): column, centred, gap 12, padding 48 16 (override via `paddingTop`); icon 56 px box, padding 16, radius 18, brand on brand-soft, icon 24 px; text body; optional `Button variant="secondary" autoWidth` min-width 200.

`SectionHeader` (145–147): row, baseline, space-between, margin-top `space.section` 28 (first: 8), margin-bottom 10; title `section`; link brand 500 14/20.

`SyncStatus` (323–326): row, gap 6, 14/20 ink-2, 8 px dot (`fine`; `stale` → tight text+dot; `error` → over; `syncing` → 16 px spinner instead of dot, `never` → no dot? The prototype's "nog niet bijgewerkt" keeps the green dot; match the reference).

`ScreenHeader` (93–100, 96–98): row, align flex-start (sub: center), gap 12, padding 12 `space.screen` 8; left column flex 1 with `title` text + sync; icons row gap 4, margin-end −8, each `IconButton` 40 px radius 12 sheet bg `shadow.card` ink-2 icon, count badge 18 px over bg white 11 px 600 with 2 px paper border at top −4 end −4. `back`: chevron-l + label, brand 500, height 32, margin-start −4.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/components
git commit -m "D1: HeroNumber, PaceRuler, Banner, EmptyState, headers"
```

---

### Task 4: Rows — ListRow, TransactionRow, ReceiptItemRow, AlertRow, ReviewCard, QuickAction, SearchField, Segmented, Switch

**Files:**
- Create: `src/components/ListRow.tsx`, `TransactionRow.tsx`, `ReceiptItemRow.tsx`, `AlertRow.tsx`, `ReviewCard.tsx`, `QuickAction.tsx`, `SearchField.tsx`, `Segmented.tsx`, `Switch.tsx`, `List.tsx`, `src/components/__tests__/rows.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export interface TxRowModel { id: number; kind: 'transaction' | 'purchase'; name: string; initials: string; categoryKey: string | null; categoryLabel: string | null; commitmentLabel: string | null; amountCents: number; income: boolean; dateLabel: string; hasReceipt: boolean; needsReview: boolean; pending: boolean; mail: boolean; refunded: boolean; klarnaPlan: string | null; accountShort: string | null }
  export function TransactionRow(p: { tx: TxRowModel; onPress: () => void }): JSX.Element;
  export function ListRow(p: { title: string; sub?: string; tile?: { icon: IconName; color: string }; value?: string; valueTone?: 'default' | 'tight' | 'over'; chevron?: boolean; onPress?: () => void; right?: ReactNode }): JSX.Element;
  export function List(p: { children: ReactNode; card?: boolean }): JSX.Element;      // .list: column, hairline `rule` between children; card → wrapped in Card
  export function ReceiptItemRow(p: { name: string; qty?: string; kind?: string | null; kindKey?: string | null; priceCents: number; discount?: boolean; muted?: boolean; onPress?: () => void }): JSX.Element;
  export function AlertRow(p: { title: string; sub: string; time: string; tone?: 'default' | 'warn' | 'critical'; read?: boolean; onPress?: () => void }): JSX.Element;
  export function ReviewCard(p: { title: string; sub: string; onPress: () => void }): JSX.Element;
  export function QuickAction(p: { items: { icon: IconName; label: string; color: string; onPress: () => void }[] }): JSX.Element;
  export function SearchField(p: { value: string; placeholder: string; onChange: (v: string) => void; trailing?: ReactNode }): JSX.Element;
  export function Segmented(p: { options: string[]; value: number; onChange: (i: number) => void }): JSX.Element;
  export function Switch(p: { value: boolean; onChange: (v: boolean) => void; label: string; sub?: string }): JSX.Element; // .toggle + .switch
  ```

- [ ] **Step 1: Write the failing test**

```tsx
import { render } from '@testing-library/react-native';
import { TransactionRow } from '../TransactionRow';
const base = { id: 1, kind: 'transaction' as const, name: 'Albert Heijn', initials: 'AH', categoryKey: 'boodschappen', categoryLabel: 'Boodschappen', commitmentLabel: null, amountCents: -6742, income: false, dateLabel: 'gisteren', hasReceipt: true, needsReview: false, pending: false, mail: false, refunded: false, klarnaPlan: null, accountShort: null };
test('shows category chip, receipt icon and amount without sign', () => {
  const { getByText, getByTestId } = render(<TransactionRow tx={base} onPress={() => {}} />);
  expect(getByText('Boodschappen')).toBeTruthy(); expect(getByTestId('icon-receipt')).toBeTruthy(); expect(getByText('€ 67,42')).toBeTruthy();
});
test('income shows a plus sign and the solid green avatar', () => {
  const { getByText } = render(<TransactionRow tx={{ ...base, income: true, amountCents: 245000, categoryKey: 'inkomen' }} onPress={() => {}} />);
  expect(getByText('+ € 2.450,00')).toBeTruthy();
});
test('commitment rows show "vaste last X" instead of a chip', () => {
  const { getByText } = render(<TransactionRow tx={{ ...base, commitmentLabel: 'Ziggo', categoryKey: 'abonnementen', categoryLabel: null }} onPress={() => {}} />);
  expect(getByText(/Ziggo/)).toBeTruthy();
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`TransactionRow` from `.row.two` (216–224) and `txRow()` in `7-js.html` lines 96–99: min-height `size['row-2']` 64, padding 8 0, gap 12; avatar; main (flex 1, min-width 0): l1 row gap 8: name (500, ellipsis) + receipt icon (ink-2) + `?` sm chip when needsReview; l2 row gap 8, 14/20 ink-2, margin-top 2: `dateLabel` then — commitment → `tr(\`vaste last ${label}\`)` via composer `fixedCostLabel(label)`; else category chip (sm, category); `mail` → chip sm `t('e-mail')`; `pending` → chip sm `t('e-mail')` + status chip `tight` sm `t('in-afwachting')`; `klarnaPlan` → category chip `openstaand` `Klarna` + ink-2 text of the plan; right: `MoneyText size="m" sign={income ? 'plus' : 'none'}` (debits show no minus: the prototype prints `€ 67,42`). Refunded: name struck through + `t('terugbetaald')` chip. Pending rows are set in ink-2 until matched. `accountShort` shows in l2 when not null.

`ListRow` from `.row` (56 px) with optional `Tile`, `.val` (13/18 ink-2, end-aligned, max 48 %), chevron `ink-3`. `List` draws the 1 px `rule` separators between children (`.list > * + *`). `ReceiptItemRow` (229–231): min-height 48, padding 6 0, gap 10, name flex 1 (+ 14 px meta line for qty), kind chip sm category (kind → key map from `7-js.html` `KINDKEY`: staple→boodschappen, vers→vers, snack→uiteten, drank→vervoer, kant-en-klaar→kleding, huishouden→huishouden, verzorging→sparen, non-food→overig), amount; `discount` rows in `category.inkomen` with `sign: 'auto'`. `AlertRow` (260–266): row gap 12 padding 12 0 align flex-start; dot 36 px radius 12 brand on brand-soft (warn: tight; critical: over; read: ink-3 on paper); main weight 500 (read: 400, ink-2) + small 14/20 ink-2; time 13 px ink-3 padding-top 2. `ReviewCard` (4b line 21): Card row padding 14 16 gap 12, Tile `sparen` check icon, title 500, sub meta ink-2, chevron. `QuickAction` (171–174): 3-column grid gap 10 margin-top 16; each: sheet bg, radius 14, `shadow.card`, padding 12 8, column gap 8, 13 px 500 ink; icon box 40 px radius 13 colour on 14 % tint, stroke 2. `SearchField` (269–272): height 48, `radius.input`, sheet bg, 1 px rule border, padding 0 14, gap 10, search icon ink-3, `TextInput` 16 px placeholder ink-3. `Segmented` (283–285): paper bg radius button padding 3; buttons height 36 14 px ink-2 radius 9; selected brand 600 sheet bg `shadow.card`. `Switch` (279–282): 44 × 26, radius 13, rule bg / brand when on, 20 px white knob at start 3 / 21, 120 ms.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/components
git commit -m "D1: list rows, alert row, quick actions, inputs"
```

---

### Task 5: TabBar, Sheet, Dialog, Toast and the overlay store

**Files:**
- Create: `src/state/overlay.ts`, `src/components/TabBar.tsx`, `src/components/Sheet.tsx`, `src/components/Dialog.tsx`, `src/components/Toast.tsx`, `src/components/OverlayHost.tsx`, `src/state/__tests__/overlay.test.ts`
- Modify: `app/(tabs)/_layout.tsx`, `app/_layout.tsx` (mount `OverlayHost` inside `AppProviders`)

**Interfaces:**
- Produces:
  ```ts
  export type SheetId = 'explain' | 'check' | 'wish' | 'cash' | 'income' | 'category' | 'accounts' | 'link-receipt' | 'item-edit' | 'candidate' | 'decide' | 'provision' | 'goal' | 'liability' | 'purchase' | 'contract' | 'quiet' | 'ai-test' | 'provider';
  export type DialogId = 'delete-receipt' | 'inactive' | 'restore' | 'disconnect' | 'consent' | 'mail' | 'mail-disconnect';
  export interface Overlay { sheet: { id: SheetId; props?: Record<string, unknown> } | null; dialog: { id: DialogId; props?: Record<string, unknown> } | null; toast: { text: string; action?: { label: string; onPress: () => void } } | null;
    openSheet(id: SheetId, props?: Record<string, unknown>): void; closeSheet(): void; openDialog(id: DialogId, props?: Record<string, unknown>): void; closeDialog(): void; toast(text: string, action?: Overlay['toast'] extends infer T ? T extends { action?: infer A } ? A : never : never): void; hideToast(): void }
  export const useOverlay: UseBoundStore<StoreApi<Overlay>>;
  export function Sheet(p: { children: ReactNode; sticky?: ReactNode; onClose: () => void }): JSX.Element;
  export function Dialog(p: { title: string; body: string; actions: { label: string; variant: 'secondary' | 'primary' | 'danger'; onPress: () => void; autofocus?: boolean }[] }): JSX.Element;
  export function TabBar(p: BottomTabBarProps): JSX.Element;
  ```
- Sheet content components are registered in `src/components/sheets/index.ts` as `Record<SheetId, ComponentType<any>>`; D1 registers the nine it builds and stubs the rest with `null` (D2/D3 fill them).

- [ ] **Step 1: Write the failing test**

```ts
import { useOverlay } from '../overlay';
test('opening a sheet replaces the previous one; toast auto-hides after 2500 ms', () => {
  jest.useFakeTimers();
  useOverlay.getState().openSheet('check'); useOverlay.getState().openSheet('wish');
  expect(useOverlay.getState().sheet?.id).toBe('wish');
  useOverlay.getState().toast('x'); expect(useOverlay.getState().toast?.text).toBe('x');
  jest.advanceTimersByTime(2500); expect(useOverlay.getState().toast).toBeNull();
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`src/state/overlay.ts` with zustand; `toast()` sets a timer of 2500 ms (`clearTimeout` on re-toast), matching `toast()` in `7-js.html` line 108.

`TabBar` from `.tabbar` (134–141): height 74, padding-bottom 6, sheet bg, 1 px top rule, five cells `1fr 1fr 72px 1fr 1fr`; tab: column, gap 2, 12/16 ink-2; icon 24 px in a 48 × 30 pill (padding 3 12, radius 15) that gets `brand-soft` bg + brand colour + stroke 2 when current; label 500 when current. Centre cell: FAB `size.fab` 56, round, gradient 145° `hero-2 → brand-deep`, `shadow.fab`, `plus` icon 26 px stroke 2.25 white, margin-top −18. Labels: `t('vandaag')`, `t('transacties')`, `t('plan')`, `t('inzicht')`; FAB accessibility label `t('scan-bon')`. Use it in `app/(tabs)/_layout.tsx` via `<Tabs tabBar={(p) => <TabBar {...p} />}>` and hide the tab bar on `no-tabs` screens (scan camera/processing/review, weekly review) with `tabBarStyle: { display: 'none' }` on those routes.

`Sheet` from `.sheet-layer/.sheet` (289–297): absolute fill scrim `color.scrim`, sheet anchored bottom, max-height 88 %, sheet bg, top radii `radius.sheet`, padding 8 `space.sheet` `space.sheet`, handle 36 × 4 rule radius 2 centred margin-bottom 12, scrollable body, optional sticky footer padding-top 16; slide-in `dur.sheet` (use `Animated.timing` with the token if `theme/tokens.ts` exports durations; otherwise 220 ms). `Dialog` (305–308): absolute, left/right 24, vertically centred, sheet bg, radius card, padding 20 20 16, shadow; title `section`, body 15 px ink-2 margin-top 8, `btn-row` margin-top 16 with 44 px buttons. The safe choice is listed first and gets `autofocus`. `Toast` (313–315): absolute left/right 16 bottom 90, ink bg, paper text, radius button, padding 12 16, 14 px, optional action in `hero-glow` 600.

`OverlayHost` renders the current sheet (looked up in `sheets/index.ts`), dialog and toast above the navigator.

- [ ] **Step 4: Run, commit**

```powershell
git add src/state/overlay.ts src/components app
git commit -m "D1: tab bar, sheet, dialog, toast and overlay store"
```

---

### Task 6: Repositories and hooks for Today, Transactions, Receipts, Inbox

**Files:**
- Create: `src/data/repos/accounts.ts`, `transactions.ts`, `budgets.ts`, `commitments.ts`, `receipts.ts`, `alerts.ts`, `settings.ts`, `plan.ts`, `src/data/repos/index.ts`, `src/hooks/useToday.ts`, `useTransactions.ts`, `useTransaction.ts`, `useReceipt.ts`, `useInbox.ts`, `src/hooks/__tests__/useToday.test.ts`

**Interfaces:**
- Produces (all repo functions take `db: Db` first, return plain objects; hooks wrap them in `useQuery` with keys `['today', demo, state]`, `['transactions', filters]`, `['transaction', id]`, `['receipt', id]`, `['inbox']`):
  ```ts
  // repos
  export function listAccounts(db): Promise<{ id: number; name: string; short: string; ibanMasked: string; role: 'current' | 'savings'; inBudget: boolean; balanceCents: number | null; balanceAsOf: string | null }[]>;
  export function listTransactions(db, f: { cycleStart?: string; cycleEnd?: string; search?: string; needsReview?: boolean; categoryId?: number; accountId?: number; limit?: number }): Promise<TxRowRaw[]>;
  export function getTransaction(db, id: number): Promise<TxDetailRaw | null>;
  export function listBudgetsWithSpend(db, cycleStart: string, cycleEnd: string): Promise<{ categoryId: number; key: string; label: string; limitCents: number; spentCents: number; referenceCents: number | null; medianCents: number | null }[]>;
  export function listCommitments(db): Promise<{ id: number; label: string; amountCents: number; dueDay: number; active: boolean; categoryKey: string }[]>;
  export function fixedDueAndPaid(db, cycleStart: string, cycleEnd: string): Promise<{ dueCents: number; paidCents: number; next: { label: string; date: string; amountCents: number } | null }>;
  export function getReceipt(db, id: number): Promise<{ id: number; merchant: string; store: string | null; purchasedAt: string; totalCents: number; items: { name: string; qty: number; kind: string | null; priceCents: number; discount: boolean }[]; transactionId: number | null } | null>;
  export function listAlerts(db): Promise<{ id: number; kind: string; title: string; body: string; createdAt: string; readAt: string | null; tone: 'default' | 'warn' | 'critical'; link: string | null }[]>;
  export function getSetting<T>(db, key: string): Promise<T | null>;
  export function planTotals(db): Promise<{ provisionsMonthlyCents: number; savingsMonthlyCents: number; liabilitiesOutstandingCents: number; buffer: { targetCents: number; savedCents: number; monthlyCents: number } | null }>;
  // hooks
  export function useToday(): UseQueryResult<TodayModel>;
  export interface TodayModel { setup: boolean; payday: number | null; cycle: Cycle | null; hero: { safeCents: number; perDayEuros: number; negative: boolean } | null; balance: { cents: number; asOf: string; accounts: number } | null; fixed: { remainingCents: number; foundCents: number; next: { label: string; date: string; status: 'fine' | 'tight' | 'over'; shortCents?: number } | null }; liabilitiesCents: number; rulers: { categoryKey: string; label: string; spentCents: number; limitCents: number; status: PaceStatus }[]; toConfirm: { fixed: number; receipts: number }; latest: TxRowModel[]; inboxUnread: number; sync: { state: 'ok' | 'syncing' | 'stale' | 'error' | 'never'; text: string }; banners: BannerModel[]; showReview: boolean; paydayBanner: boolean }
  ```
- The hooks own all mapping to view models (`TxRowModel` from Task 4) and call `cycleFor`, `safeToSpend`, `paceStatus` from `src/engine/`. Today's `perDayEuros` for the demo reference is read from `settings.heroPerDayEuros` when present (Stage 0 Task 8 note); otherwise `Math.floor(perDayCents / 100)`.

- [ ] **Step 1: Write the failing test (hook logic on the fixture, no SQLite)**

`src/hooks/__tests__/useToday.test.ts` tests the pure mapper exported from the hook file:
```ts
import { buildToday } from '../useToday';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
test('buildToday reproduces the Today reference figures', () => {
  const m = buildToday({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.hero?.safeCents).toBe(41230);
  expect(m.cycle?.left).toBe(11);
  expect(m.rulers.map((r) => r.status)).toEqual(['fine', 'over', 'fine']); // Boodschappen, Uit eten, Vervoer as on the reference
  expect(m.latest).toHaveLength(2);
  expect(m.toConfirm).toEqual({ fixed: 3, receipts: 2 });
});
```
`fixtureViews()` is a small test helper in the same file that turns fixture arrays into the repo result shapes (`listBudgetsWithSpend` etc.) so the mapper can be tested without a database.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement repos with Drizzle queries and the hooks**

`listBudgetsWithSpend`: `select budgets join categories left join sum(-amount_cents) of transactions where booking_date between cycleStart and cycleEnd and amount_cents < 0 grouped by category`. `listTransactions`: order by `booking_date desc, id desc`; `search` matches `display_name like %q%` or `description_raw`; join categories for `key`/`name`, commitments for `label`, accounts for `short`. `buildToday(input)` is a pure function exported next to `useToday` that computes the model from repo results; `useToday` calls `useQuery` → repos → `buildToday`. `TodayModel.banners` for the states: `setup` → four banners (`t('importeer-je-banktransacties')`/`t('stap-1-van-4')` → route `/settings/import`, `t('stel-je-salarisdag-in')`/`t('gevonden-eur-2-450-op-de-24e')` → sheet `income`, `t('bevestig-je-vaste-lasten')`/`t('14-gevonden')` → `/plan/confirm`, `t('koppel-je-bank-voor-automatische-updates')`/`t('optioneel')` → `/settings/banks` + muted `t('later')`); `nopayday` → the payday banner only; `negative` → `over` banner `t('salaris-nog-niet-ontvangen')`/`t('verwacht-24-sep')` and `tight` banner `t('bank-niet-bereikbaar-je-gegevens-zijn-van-3-dagen-geleden')`/`t('probeer-later-opnieuw')` → `/settings/diagnostics`; `payday` → brand banner `t('salaris-ontvangen-zet-eur-250-apart-voor-buffer')`/`t('periodieke-overboeking-op-de-25e')` with `t('open-abn-amro')` + muted `t('gedaan')`. Check each id exists in `i18n/nl.json` (`node -e "console.log(require('./i18n/nl.json')['stap-1-van-4'])"`); if an id is missing, the slug differs — search `design/strings.json` for the Dutch text and use the real id.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/data/repos src/hooks
git commit -m "D1: repositories and Today/Transactions/Receipt/Inbox hooks"
```

---

### Task 7: Today screen — five states

**Files:**
- Modify: `app/(tabs)/index.tsx`, `tools/design-sync/tests/routes.json` (`today`, `today-setup`, `today-payday`, `today-negative`, `today-nopayday` → `done`)
- Create: `src/screens/Today.tsx`

Reference: `design/reference/{en,nl,ar}/today*.png`; markup `2-shell.html` 63–131, `4b-extra-screens.html` 1–83.

- [ ] **Step 1: Compose the screen**

`src/screens/Today.tsx` renders, top to bottom inside a `ScrollView` with `paddingHorizontal: space.screen`, `paddingBottom: 24`:
1. `ScreenHeader` title `t('vandaag')`, `SyncStatus` from `model.sync`, icons `bell` (count = `inboxUnread`, label composer `inboxUnread(n)`), `chat`, `settings` → `router.push('/inbox' | '/chat' | '/settings')`.
2. `Banner` for each `model.banners`.
3. `HeroNumber`: `safeCents` (null in setup/nopayday), meta = composer `heroMeta(perDayEuros, left)` → `€ 23 per dag, nog 11 dagen tot salaris`; `negative` → meta composer `belowZero(cents)`; setup → meta `t('importeer-eerst-je-transacties')`; nopayday → `metaLink` `t('stel-je-salarisdag-in')` → sheet `income`; progress `{ fraction: elapsed/days, tick: same, start: formatDay(cycle.start), middle: composer dayOf(elapsed, days), end: composer paydayOn(formatDay(nextPayday)) }`; onPress → sheet `explain`.
4. `QuickAction` (not in setup/nopayday/payday/negative? — check each reference: the data state shows it; `today-setup` does not; `today-payday` does not; `today-negative` does not; `today-nopayday` does not).
5. Figures `Card` (`.figures`: margin-top 16, padding 10 16, rows min-height 40 with `rule` separators, `.kv`: space-between baseline, key 14 px ink-2 with the bold part 16 px ink): Saldo · `relativeDay` · composer `accountsCount(n)` → sheet `accounts`; Vaste lasten `t('nog-te-betalen')`; next commitment row `Huur, 24 sep` with status chip (`op schema` fine / `€ 210 tekort` over) → `/plan/fixed`; Openstaand Klarna → amount. Variants per state as in the markup (negative: `3 dagen geleden`, no Klarna row; nopayday: Saldo gisteren + `Vaste lasten gevonden`).
6. `SectionHeader` `t('budgetten')` + link `t('alles')` → `/plan/budgets`; three `PaceRuler`s (Boodschappen, Uit eten, Vervoer) → `/insights/category/<key>`; setup → `EmptyState` icon `plan` text `t('na-het-importeren-stel-ik-budgetten-voor')`.
7. `SectionHeader` `t('te-bevestigen')` + count chips `bank` composer `fixedCostsCount(3)` → `/plan/confirm`, `receipt` composer `receiptsCount(2)` → `/scan/review/demo-lidl-34-18`.
8. Payday state: `SectionHeader` `t('weekoverzicht')` + `ReviewCard` → `/review` instead of 5–7.
9. `SectionHeader` `t('laatste-transacties')` + link → `/transactions`; `List card` of `TransactionRow` for `model.latest` (2 rows).

`app/(tabs)/index.tsx` becomes `export { Today as default } from '@/screens/Today';`.

- [ ] **Step 2: Visual check loop**

Run `npm run web`; set the five ids to `done` in `routes.json`; run `npx playwright test -c tools/design-sync/playwright.config.ts visual -g "today"`. Open `design/visual-report/index.html`, compare the diff image side by side with the reference, adjust spacing/typography in the components (never in the screen with magic numbers: fix the component whose CSS quote you got wrong), repeat until all 15 tests pass. Common causes: font weight names not loaded, `lineHeight` missing, shadow rendering (web `boxShadow`), NBSP vs space in amounts (decide once, Stage 0 Task 4 note).

- [ ] **Step 3: Drift check and commit**

Run: `npm run drift` → `routes.json complete: 5 of 61 screens done`.
```powershell
git add app src/screens tools/design-sync/tests/routes.json
git commit -m "D1: Today screen in five states"
```

---

### Task 8: Sheets reachable from Today — HeroExplain, Check, Wish, Cash, Accounts, IncomeEdit

**Files:**
- Create: `src/components/AmountInput.tsx`, `src/components/Verdict.tsx`, `src/components/sheets/HeroExplain.tsx`, `Check.tsx`, `Wish.tsx`, `Cash.tsx`, `Accounts.tsx`, `IncomeEdit.tsx`, `src/components/sheets/index.ts`, `src/engine/purchaseCheck.ts`, `src/engine/__tests__/purchaseCheck.test.ts`
- Reference images: `design/reference/en/sh-explain.png`, `sh-check.png`, `sh-wish.png`, `sh-cash.png`, `sh-accounts.png`, `sh-income.png` (English only; sheets are not in `routes.json`, so compare by eye at 412 px using the Playwright MCP or a browser).

**Interfaces:**
- Produces:
  ```ts
  export function AmountInput(p: { valueCents: number | null; onChange: (cents: number | null) => void; autoFocus?: boolean }): JSX.Element; // .amount-input: 64 px, paper bg, rule border, € 28px ink-3, digits 28/32 600 tabular
  export function Verdict(p: { word: 'fits' | 'tight' | 'notNow'; lines: string[] }): JSX.Element; // .verdict: paper bg (fine-bg/tight-bg/over-bg by word), radius 14, padding 14 16, word 700 22/28, lines 15 px
  export function purchaseCheck(i: { amountCents: number; safeCents: number; perDayCents: number; left: number; category?: { spentCents: number; limitCents: number; label: string } }): { word: 'fits' | 'tight' | 'notNow'; daysOfAllowance: number; categoryAfterCents?: number; perDayAfterCents: number };
  ```

- [ ] **Step 1: Write the failing engine test** (rule from `runCheck()` in `7-js.html` line 50: fits when amount ≤ safe and per-day-after ≥ 60 % of per-day; tight when amount ≤ safe; notNow otherwise — read the function and encode exactly what it does)

```ts
import { purchaseCheck } from '../purchaseCheck';
test('€ 80 sneakers against € 412,30 fits, 3.5 days of allowance, clothing would be 176 of 150', () => {
  const r = purchaseCheck({ amountCents: 8000, safeCents: 41230, perDayCents: 2300, left: 11, category: { spentCents: 9600, limitCents: 15000, label: 'Kleding' } });
  expect(r.word).toBe('fits'); expect(r.daysOfAllowance).toBeCloseTo(3.5, 1); expect(r.categoryAfterCents).toBe(17600);
});
```

- [ ] **Step 2: Implement `purchaseCheck` to make it pass**, then the sheets:

- `HeroExplain` (`5-sheets.html` 115–131): title `t('hoe-is-dit-berekend')`, a list of `.kv` rows: `t('inkomen-deze-periode')` + 2.450 · `− Vaste lasten` 1.830 · `− Potjes` 165 · `− Sparen (Buffer)` 250 · `− Variabel uitgegeven` 642,70 · total `t('vrij-te-besteden')` 412,30 · `t('per-dag-11-dagen')` € 37,48; data from `useToday()`.
- `Check`: title `t('kan-ik-dit-betalen')`, `AmountInput` default 80 00, category select (`t('categorie-optioneel')`, a `Segmented`-like picker of the variable categories), `Verdict` with lines from composers (`daysOfAllowance(3.5)` → `Dit is 3,5 dag van je dagbudget.`, `categoryAfter('Kleding', 176, 150)`, `thenPerDay(16)`), sticky `Button primary` `t('zet-op-wensenlijst')` + `secondary` `t('sluiten')`.
- `Wish`: title `t('nieuwe-wens')`, fields `t('wat')` / `t('bedrag')` / `t('link-of-categorie-optioneel')`, toggle row `t('beslis-over-7-dagen')` + sub `t('14-dagen-vanaf-eur-250')` + text button `t('wijzig')`, sticky primary `t('parkeren')` → toast composer `parkedUntil('20 sep')`.
- `Cash`: title `t('contant')`, `AmountInput`, category filter chips (Boodschappen pressed), note field, sticky primary `t('opslaan')` → toast `t('contant-genoteerd')`.
- `Accounts` (`5b-extra-sheets.html` 1–15): read the markup; rows per account with masked IBAN (`LtrText`), balance, "in budget" state.
- `IncomeEdit` (`5-sheets.html` 50–63): title `t('inkomen')`, meta `t('gevonden-6-laatste-24-aug')`, name field, `AmountInput` 2450, `Segmented` (`t('maandelijks')`, `t('per-4-weken')`, `t('jaarlijks')`), day field `t('24e')`, `Switch` `t('dit-is-mijn-hoofdinkomen')` / `t('bepaalt-de-salarisdag')`, sticky primary `t('opslaan')`.

In demo mode, save actions only toast; real persistence arrives in Phase 2/6. Register all six in `sheets/index.ts`.

- [ ] **Step 3: Run tests, commit**

```powershell
git add src/components src/engine
git commit -m "D1: Today sheets — explain, check, wish, cash, accounts, income"
```

---

### Task 9: Transactions list, empty state, detail (three variants), receipt detail, CategoryPicker and LinkReceipt sheets

**Files:**
- Create: `src/screens/Transactions.tsx`, `src/screens/TransactionDetail.tsx`, `src/screens/ReceiptDetail.tsx`, `src/components/PurchasePlan.tsx`, `src/components/sheets/CategoryPicker.tsx`, `src/components/sheets/LinkReceipt.tsx`, `src/components/CopyBlock.tsx`
- Modify: `app/(tabs)/transactions/index.tsx`, `app/(tabs)/transactions/[id].tsx`, `app/receipts/[id].tsx`, `app/purchases/[id].tsx`, `routes.json` (`transactions`, `transactions-empty`, `tx-detail`, `tx-detail-commit`, `tx-detail-pending`, `receipt-detail` → `done`)

References: `2-shell.html` 133–176, `4b-extra-screens.html` 84–137, `3-scan-plan.html` 49–77, `5-sheets.html` 83–114 (CategoryPicker), `5b-extra-sheets.html` 16–28 (LinkReceipt).

- [ ] **Step 1: Transactions list**

Header title `t('transacties')`; `SearchField` placeholder `t('zoek-winkel-of-omschrijving')`; horizontally scrolling filter chips (`chips.scroll-x`: no wrap, negative margins `−space.screen`, padding `space.screen` 4, margin-top 12): `t('deze-periode')` ▾, `t('categorie')` ▾, `t('rekening')` ▾, and the review chip composer `toCheckCount(4)` with `pressed` state toggling `needsReview`; list grouped by day: `.day-head` (row space-between, 13 px 500 ink-2, padding 20 4 6; first 8 top) with the day label and the day's debit subtotal (`MoneyText meta`, empty when 0), then `List` of `TransactionRow`. Search with no results → `EmptyState` icon `search`, composer `nothingFoundFor(q)`, secondary `t('wis-zoekopdracht')`. `state=empty` → `EmptyState` icon `tx` `t('nog-geen-transacties')` + secondary `t('importeer-camt')` → `/settings/import`, paddingTop 96. Row press → `/transactions/<id>` (kind purchase → `/purchases/<id>`). The demo ids in the routes (`demo-ah-67-42`, `demo-huur-1150`, `demo-bol-103`) are `dedupeHash` values: `[id].tsx` resolves a non-numeric id through `getTransactionByHash`. Add that repo function.

- [ ] **Step 2: Transaction detail**

Header `back` label `t('transacties')`. Body: `MoneyText l` margin-top 8; row gap 12 margin-top 4: `Avatar` + name (`title` 600); meta line `relativeDay · accountName ibanMasked` (LtrText for the IBAN); commitment variant adds a `Card` (margin-top 20, padding 4 16) with a `Switch` row `Onderdeel van vaste last: Huur` / `t('zet-uit-om-te-ontkoppelen')` (composer `partOfFixedCost(label)`); `SectionHeader` `t('categorie')` + link `t('wijzig')` → sheet `category`; category chip; `SectionHeader` `t('bon')` → either a `ListRow`-like row to the receipt (`Albert Heijn, 14 artikelen` composer `receiptItems(name, n)`, date, amount, chevron, hairlines) or `Button secondary` `t('koppel-bon')` → sheet `link-receipt`; `SectionHeader` `t('bankomschrijving')` + `CopyBlock` (sheet bg, `radius.input`, padding 12 14, meta ink-2 text + `copy` icon); actions column margin-top 32 gap 4: text buttons `t('markeer-als-vaste-last')`, `t('markeer-als-inkomen')` → toast `t('kandidaat-aangemaakt-bevestig-in-plan')`. Pending purchase variant (`/purchases/[id]`): meta chips row (`e-mail`, `in afwachting` tight, `Klarna` category openstaand), `PurchasePlan` card (rows `Betaal in 3 delen` / `3 × € 34,33`, `Volgende termijn` / `5 okt`, `Bestelnummer` / `1027 4431 88`), explanatory paragraph `t('nog-niet-gezien-op-je-bankrekening-…')` (find the id), items list, category, actions `t('betaald-met-cadeaukaart-of-contant')`, danger `t('negeer-deze-aankoop')`.

- [ ] **Step 3: Receipt detail**

Header `back` `t('terug')` + right text button `t('bewerken')` → `/scan/review/<hash>`. Body: kv row `Albert Heijn, Veghel` (title 500) / `10 sep`; kv `MoneyText l` / composer `itemsCount(14)`; `SectionHeader` `t('transactie')` + hairlined row to the transaction; `SectionHeader` `t('artikelen')` + `List card` of `ReceiptItemRow` (6 rows + a muted `… 9 meer` row); danger text button `t('verwijder-bon')` margin-top 32 → dialog `delete-receipt` (title `t('bon-verwijderen')`, body `t('de-14-artikelen-verdwijnen-uit-je-inzichten-de-transactie-blijft-staan')`, actions `t('annuleren')` secondary autofocus, `t('verwijderen')` danger → toast `t('bon-verwijderd')`).

- [ ] **Step 4: Sheets** — `CategoryPicker` (search field `t('zoek-categorie')`, grouped category rows with `Avatar`-style swatches, a `Switch`/checkbox row `Ook toepassen op 14 eerdere transacties van Albert Heijn` composer `applyToEarlier(n, merchant)`, sticky primary `t('opslaan')` → toast composer `categorySaved(label, n)`); `LinkReceipt` (list of unlinked receipts with `ReceiptItemRow`-like rows; read `5b-extra-sheets.html` 16–28).

- [ ] **Step 5: Visual loop and commit**

Set the six ids to `done`; run `npx playwright test -c tools/design-sync/playwright.config.ts visual -g "transactions|tx-detail|receipt-detail"` until green in three languages. `npm run drift` → `11 of 61 done`.
```powershell
git add app src routes.json
git commit -m "D1: Transactions, transaction detail variants, receipt detail"
```

---

### Task 10: Scan — camera, processing, review, failed; ItemEdit sheet

**Files:**
- Create: `src/screens/ScanCamera.tsx`, `src/screens/ScanProcessing.tsx`, `src/screens/ReceiptReview.tsx`, `src/components/ReceiptThumb.tsx`, `src/components/Steps.tsx`, `src/components/sheets/ItemEdit.tsx`, `src/hooks/useScan.ts`
- Modify: `app/(tabs)/scan/index.tsx`, `app/(tabs)/scan/review/[id].tsx`, `app/(tabs)/_layout.tsx` (hide tab bar on scan routes), `routes.json` (`scan-camera`, `scan-processing`, `scan-failed`, `scan-review` → `done`)
- Install: `npx expo install expo-camera expo-image-picker expo-image-manipulator` (native use in Phase 4; D1 only needs the permission plumbing).

References: `3-scan-plan.html` 1–48, `4b-extra-screens.html` 138–152; CSS 380–394.

- [ ] **Step 1: `/scan` renders by `session.state`**

- default (`scan-camera`): full-bleed `.camera` view: bg `#0B0F17` is not a token → use `color.ink` darkened? No: request the token through the design-change path in the PR; until then use `color.ink` (the diff will be small on a solid area; if it exceeds the budget, the token is added to the prototype `:root` as `--color-camera` and regenerated, per AGENTS.md §5). Close `IconButton`-like control top-start (`x`), hint 14 px white 90 % at 12 % height `t('leg-de-bon-plat-alles-in-beeld')`, guide 240 × 400 rounded 12 with 2 px white 70 % border, corner brackets 28 px `hero-glow` 3 px, dimmed surroundings (35 % black overlay outside the guide: draw four `View`s), a translucent chip `t('nog-een-foto-lange-bon')` at bottom 130, controls row at bottom 36: gallery (`image`), shutter (72 px white ring — read `.shutter` in `1-head.html` for exact size), flash (`zap`). On native the background is `CameraView` from expo-camera; on web and in demo mode it is the solid colour. Shutter → `router.push('/scan?state=processing')` in demo, else Phase 4.
- `processing`: header `back` `t('annuleren')` → `/scan`; `ReceiptThumb` (96 × 140 sheet card with 8 grey lines, margin 32 auto 24); `Steps` column gap 12 centred: current step with 16 px spinner + `t('bon-lezen')` (500 ink), then `t('artikelen-indelen')`, `t('koppelen-aan-transactie')` in ink-3.
- `failed`: same with the thumb at 50 % opacity, steps: done (`check`, fine) / failed (`x`, over) / pending; paragraph `t('kon-de-bon-niet-lezen-probeer-een-scherpere-foto')` in over centred margin 32 0 16; `btn-row` (gap 12) of two secondary buttons `t('opnieuw')` → `/scan`, `t('handmatig-invoeren')` → `/scan/review/demo-lidl-34-18`.

- [ ] **Step 2: Receipt review**

Header `back` `t('terug')`. kv `Lidl, Veghel` (title 500) / `ma 12 sep`; kv `MoneyText l` 34,18 / `t('totaal')`; linked line `Gekoppeld aan: Lidl € 34,18 gisteren` composer `linkedTo(merchant, cents, day)` + 16 px `check` icon in fine; `List` margin-top 24 of `ReceiptItemRow` from the receipt (11 rows, `Bonus korting` discount) → press opens sheet `item-edit` with the row; link-style button `t('artikel-toevoegen')` (brand 16/24) margin-top 12 → toast `t('artikel-toegevoegd')`; sum line margin-top 20 (composer `itemSumOk(cents)` → `Som artikelen € 34,18 ✓` or `itemSumMismatch(sum, total)` in tight, plus `· tik een artikel om te corrigeren`); `Button primary` margin-top 20 `t('bevestigen')` → `/` + toast composer `receiptSavedLinked('Lidl', 3418)`.

`ItemEdit` sheet (`5b-extra-sheets.html` 29–41): name field, kind chips, `AmountInput`, sticky save.

- [ ] **Step 3: Visual loop and commit**

Set the four ids to `done`; run the visual test with `-g "scan"`; `npm run drift` → `15 of 61 done`.
```powershell
git add app src package.json package-lock.json tools/design-sync/tests/routes.json
git commit -m "D1: Scan camera, processing, failed and receipt review"
```

---

### Task 11: Inbox, Chat, Weekly review (and their empty states)

**Files:**
- Create: `src/screens/Inbox.tsx`, `src/screens/Chat.tsx`, `src/screens/WeeklyReview.tsx`, `src/components/ChatBubble.tsx`, `src/components/SuggestList.tsx`, `src/components/ReviewSection.tsx`, `src/hooks/useChat.ts`, `src/hooks/useReview.ts`
- Modify: `app/inbox.tsx`, `app/chat.tsx`, `app/review.tsx`, `routes.json` (`inbox`, `inbox-empty`, `chat`, `chat-empty`, `review` → `done`)

References: `4-insights-settings.html` 73–133, `4c-extra-screens.html` 88–110; CSS 397–408.

- [ ] **Step 1: Inbox**

Header `back` `t('vandaag')`; title `t('inbox')` margin-top 4; `SectionHeader` `t('vandaag')` (margin-top 20) + `List card` of three `AlertRow`s from `useInbox()` (unread, tones from the fixture: `new_recurring` warn, `receipt_needs_review` default, `contract_expiring` warn); `SectionHeader` `t('eerder')` + `List card` of the nine read rows (fixture `alerts` with `readAt` set; times `gisteren`, `27 aug`, …). Row press follows `alert.link` (`/plan/confirm`, `/scan/review/demo-lidl-34-18`, `/purchases/demo-bol-103`, `/plan/fixed`) or toasts. `state=empty` → title + `EmptyState` icon `bell` `t('niets-nieuws')` paddingTop 96.

- [ ] **Step 2: Chat**

Header `back`; title `t('chat')`; thread column gap 12 padding-top 8: `ChatBubble me` (gradient brand→brand-deep, white, radius 16 with bottom-end 4, max-width 85 %, padding 10 14) `t('hoeveel-gaf-ik-uit-aan-snacks')`, `ChatBubble ai` (sheet bg, `shadow.card`, bottom-start 4) with a sm chip `t('opgezocht-bonnen-deze-periode')` above the text `t('eur-71-aan-snacks-en-drank-op-3-bonnen-…')`; `SuggestList` margin-top 24 gap 8 of three sheet-bg brand 500 buttons (radius button, padding 12 14, `shadow.card`) → toast `t('vraag-verstuurd')`; bottom composer bar (padding 8 20 16) with `SearchField`-styled input placeholder `t('stel-een-vraag')` and a `send` icon in brand. `state=empty` → title, paragraph `t('vragen-over-je-eigen-cijfers-kompas-kijkt-alleen-verandert-niets')` meta ink-2 margin-top 8, four suggestions → `/chat`.

- [ ] **Step 3: Weekly review** (no tab bar)

Header `back` `t('vandaag')`; title `t('weekoverzicht')`; meta `7 – 13 sep` (composer `weekRange(start, end)`); `ReviewSection` cards (margin-top 16, sheet bg, radius card, padding 14 16, shadow; h3 600 16/22 margin-bottom 6; p 14 px ink-2): `t('deze-week')` with kv `t('variabel')` / `€ 218 van € 253` (composer `ofAmount`) and p `Top 3: …`; `t('komende-7-dagen')` with kv rows `Odido, 15 sep` / 27,00 and `t('saldo-daarna')` / 1.785,40; `t('waar-ging-het-geld-heen')` p; `t('op-te-ruimen')` with a `cleanup` list (brand 500, padding 10 0, hairline top) of four links → `/transactions?review=1`, `/scan/review/demo-lidl-34-18`, `/plan/confirm`, `/plan/wishlist`; `t('iets-bijzonders-deze-week')` with an input placeholder `t('optioneel')`; `Button primary` margin-top 32 `t('klaar')` → `/` + toast `t('weekoverzicht-afgerond')`. Data from `useReview()` (fixture-derived in demo; Phase 6b computes it).

- [ ] **Step 4: Visual loop, drift, commit**

Set the five ids to `done`; visual test `-g "inbox|chat|review"`; `npm run drift` → `20 of 61 screens done`.
```powershell
git add app src tools/design-sync/tests/routes.json
git commit -m "D1: Inbox, Chat and Weekly review with empty states"
```

---

### Task 12: Stage exit — full visual run, dark check, PR

- [ ] **Step 1: Full run**

Run: `npx playwright test -c tools/design-sync/playwright.config.ts` → Expected: 60 passed (20 ids × 3 languages), 123 skipped (planned). `npm test`, `npm run typecheck`, `npm run drift` green.

- [ ] **Step 2: Dark theme smoke**

Open `http://localhost:8081/?demo=1&theme=dark` and compare Today with `design/reference/en-dark/today.png` by eye (dark is not in the visual test; note any token misuse and fix the component).

- [ ] **Step 3: Native smoke**

`npx expo run:android --device`; toggle Demo data in Settings → Diagnostics is D3, so for now set `demo: true` as the store default on `__DEV__` native builds via an env flag `EXPO_PUBLIC_DEMO=1` read in `session.ts`. Confirm Today renders and the tab bar/FAB work on the phone. Remove nothing; the flag stays for development.

- [ ] **Step 4: PR**

Open a pull request titled "D1: Today, Transactions, Scan (20 screens)". In the description list the 20 ids, paste the drift-check output and the visual-test summary, and list the two design-change requests raised (camera background token, negative hero gradient token) with the prototype lines they come from.

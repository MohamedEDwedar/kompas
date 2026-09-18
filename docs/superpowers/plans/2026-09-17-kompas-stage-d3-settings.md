# Kompas Stage D3 — Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The 17 Instellingen screens render the demo dataset pixel-close to their reference images in EN, NL and AR; every one of the 61 prototype screens is `done`; the drift check is clean and the visual job runs fully in CI.

**Architecture:** Settings is a root-level expo-router stack (`app/settings/*`). Screens compose the D1 components (`ScreenHeader`, `ListRow`, `List`, `Card`, `Button`, `Switch`, `Segmented`, `SearchField`, `Chip`, `Tile`, `Avatar`, `NotificationCard`) plus the D3 additions (`Field`, `KvRow`, `StatusCard`, `AspspPicker`, `SenderRow`, `LogViewer`, `Brand`, `AboutLockup`). Real behaviour (bank consent, backup, provider test, import) arrives in Phases 1–7; in this stage every action either changes the session store (language, theme, demo toggle) or toasts, and all values come from `useSettingsDemo()` over the fixture. Server and Telegram screens are built as UI only (design spec decision 5): the hub shows their rows only in demo mode.

**Tech Stack:** Expo + expo-router, react-native-webview (native; placeholder frame on web), zustand session store, TanStack Query hooks, @testing-library/react-native, Playwright visual test from `tools/design-sync/`.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §1 (decision 5), §4, §6 (Stage D3); `kompas-ui-spec.md` §5.28–§5.31, §5.49–§5.53; `kompas-phone-spec.md` §4.2a (provider presets), §12 (notifications, quiet hours, mute), §16 (backup); prototype parts `4-insights-settings.html` lines 132–302, `4c-extra-screens.html` lines 113–246, `5b-extra-sheets.html` lines 108–153, CSS in `1-head.html` (`.row` 216–224, `.kv` 177–179, `.input/.field` 269–274, `.toggle/.switch` 279–282, `.notif` 411–416, `.mark-sm/.wordmark` 106–108, `.brandmark` 439–442).

## Global Constraints

- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Stages 0, D1 and D2 are complete. Interfaces used by exact name: `t`, `tr`, composers in `src/i18n/compose.ts`, `useTheme`, `categoryColor`, `statusColor`, `tint`, `fontFamily`, `Txt`, `LtrText`, `Press`, `MoneyText`, `Chip`, `Avatar`, `Tile`, `Card`, `Button`, `Icon`, `ScreenHeader`, `SectionHeader`, `ListRow`, `List`, `Switch`, `Segmented`, `SearchField`, `Sheet`, `Dialog`, `useOverlay` (sheet ids `quiet`, `ai-test`, `provider`; dialog ids `restore`, `disconnect`, `consent`, `mail`, `mail-disconnect`), `NotificationCard` (built in D2 for the notifications preview; if D2 did not build it, Task 6 builds it), `useSession`, `log`, `formatCents`, `relativeDay`.
- No hex/rgb literals outside `theme/`; no inline user-facing text (`npm run drift`). The Jumbo WebView placeholder and the log viewer are the two places where prototype styling uses raw colours; both are handled in their tasks without literals.
- Pixel budget: `KOMPAS_DIFF` (2 %) per screen per language; never lowered per screen.
- Every string by id from `i18n/nl.json`. Ids assumed below were checked against the dictionary; four labels are proper nouns that may be absent (`AI`, `Telegram`, `Bank`, `Test`): look them up in `design/strings.json` first and, if absent, add them to `prototype/parts/9-i18n.html` and `8-ar.html` via the design-change path (AGENTS.md §5), regenerate, and only then use `t('ai')`, `t('telegram')`, `t('bank')`, `t('test')`.
- Amounts, IBANs, URLs, keys and log lines are `LtrText`; the log viewer is always LTR.
- Commit after every task with the attribution lines from the session's system reminder; flip `routes.json` ids to `done` only after the visual test passes in all three languages.

## File structure created by this stage

```
src/components/Field.tsx                   labelled input (.field + .input): label 14/20 ink-2 mb 6, input 48 px
src/components/KvRow.tsx                   .kv row: key (14 ink-2, bold part 16 ink) / value slot, min-height 32
src/components/StatusCard.tsx              .block/.card with a KvRow + status chip + meta line (bank, server, telegram, provider test)
src/components/AspspPicker.tsx             bank list rows with tile, name, optional chip, chevron
src/components/SenderRow.tsx               avatar + name + address · count + status chip
src/components/LogViewer.tsx               monospace card, LTR, error lines in `over`
src/components/Brand.tsx                   the Dial mark (react-native-svg) on the gradient tile, sizes 24/30/72
src/components/AboutLockup.tsx             stacked mark + wordmark + tagline
src/components/NotificationCard.tsx        (only if D2 did not create it)
src/components/sheets/QuietHours.tsx · AiTest.tsx · ProviderPicker.tsx
src/hooks/useSettingsDemo.ts               fixture-backed view models for every settings screen
src/screens/settings/Hub.tsx · Server.tsx · Banks.tsx · BankAdd.tsx · Bank.tsx · Receipts.tsx · WebViewLogin.tsx · Mail.tsx · Ai.tsx · Import.tsx · Backup.tsx · Notifications.tsx · Telegram.tsx · Language.tsx · Diagnostics.tsx · Log.tsx · About.tsx
app/settings/_layout.tsx                   Stack, headerShown false
app/settings/index.tsx · server.tsx · banks/index.tsx · banks/add.tsx · banks/[id].tsx · receipts/index.tsx · receipts/login/[source].tsx · mail.tsx · ai.tsx · import.tsx · backup.tsx · notifications.tsx · telegram.tsx · language.tsx · diagnostics/index.tsx · diagnostics/log.tsx · about.tsx
config/providers.json                      presets from phone spec §4.2a (id, displayName, base_url, key_hint, policy_url, models_endpoint, recommended)
```

---

### Task 1: Settings primitives — Field, KvRow, StatusCard, Brand, AboutLockup

**Files:**
- Create: `src/components/Field.tsx`, `src/components/KvRow.tsx`, `src/components/StatusCard.tsx`, `src/components/Brand.tsx`, `src/components/AboutLockup.tsx`, `src/components/__tests__/settings-primitives.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export function Field(p: { label: string; value?: string; placeholder?: string; onChange?: (v: string) => void; secure?: boolean; readOnly?: boolean; ltr?: boolean; trailing?: ReactNode; testID?: string }): JSX.Element;
  export function KvRow(p: { k: string; kBold?: string; value?: ReactNode; onPress?: () => void; minHeight?: number }): JSX.Element; // kBold renders first in 16 px ink, then k in 14 px ink-2
  export function StatusCard(p: { title: string; chip: { label: string; status: 'fine' | 'tight' | 'over' }; meta: string; style?: ViewStyle }): JSX.Element; // sheet bg, radius.input, padding 14 16 (Card-like block used by Bank/Server/Telegram)
  export function Brand(p: { size?: 24 | 30 | 72; shadow?: boolean }): JSX.Element; // gradient tile hero-1→hero-2, radius 8/10/20, Dial mark: ring r 8.2 stroke 1.5 on-brand, north tick 2.2 hero-glow, faint E/S/W ticks 55 % on-brand (omitted at 24), needle path M12 6.6 13.9 12 12 17.4 10.1 12Z; never mirrored: wrap in direction 'ltr'
  export function AboutLockup(): JSX.Element; // column centred gap 12 padding 32 0 8: Brand 72 with shadow, wordmark 600 28px letterSpacing -0.56 ink, tagline t('weet-wat-je-vandaag-kunt-uitgeven') meta ink-2
  ```

- [ ] **Step 1: Write the failing tests**

`src/components/__tests__/settings-primitives.test.tsx`:
```tsx
import { render, fireEvent } from '@testing-library/react-native';
import { Field } from '../Field';
import { KvRow } from '../KvRow';
import { Brand } from '../Brand';

test('Field shows its label and forwards changes', () => {
  const onChange = jest.fn();
  const { getByText, getByTestId } = render(<Field label="Server-URL" value="https://x" onChange={onChange} testID="f" />);
  expect(getByText('Server-URL')).toBeTruthy();
  fireEvent.changeText(getByTestId('f-input'), 'https://y');
  expect(onChange).toHaveBeenCalledWith('https://y');
});
test('KvRow renders the bold key part before the meta part', () => {
  const { getByText } = render(<KvRow kBold="Saldo" k="gisteren" value={null} />);
  expect(getByText('Saldo')).toBeTruthy(); expect(getByText('gisteren')).toBeTruthy();
});
test('Brand is never mirrored', () => {
  const { getByTestId } = render(<Brand size={72} />);
  expect(getByTestId('brand-mark').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ direction: 'ltr' })]));
});
```

- [ ] **Step 2: Run** → `npx jest src/components/__tests__/settings-primitives` → FAIL, modules not found.

- [ ] **Step 3: Implement**

`Field` from `.field` (margin-top 16; label 14/20 ink-2 margin-bottom 6) and `.input` (height 48, `radius.input`, sheet bg, 1 px rule border, padding 0 14, gap 10; focused: brand border + 3 px `brand-soft` ring; input 16 px ink, placeholder ink-3). `readOnly` renders a `LtrText` instead of a `TextInput`; `ltr` forces `direction: 'ltr'` on the input (URLs, keys, times).

`KvRow` from `.kv` (row, space-between, baseline, gap 12, min-height 32): left `Txt style="meta" color ink-2` containing an optional leading `Txt` 16 px ink (`kBold`) then ` ` + `k`; right is `value` (a `MoneyText`, `Chip`, or `Txt`). `onPress` wraps in `Press` with `width: '100%'`.

`Brand`:
```tsx
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '@/lib/theme';

const RADIUS = { 24: 8, 30: 10, 72: 20 } as const;
const MARK = { 24: 15, 30: 19, 72: 44 } as const;
export function Brand({ size = 30, shadow = true }: { size?: 24 | 30 | 72; shadow?: boolean }) {
  const { color, shadow: sh } = useTheme();
  const on = color['on-brand'];
  return (
    <LinearGradient colors={[color['hero-1'], color['hero-2']]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={[{ width: size, height: size, borderRadius: RADIUS[size], alignItems: 'center', justifyContent: 'center' }, shadow && size === 72 && sh.hero, shadow && size === 30 && sh.button]}>
      <View testID="brand-mark" style={[{ direction: 'ltr' }]}>
        <Svg width={MARK[size]} height={MARK[size]} viewBox="0 0 24 24">
          <Circle cx={12} cy={12} r={8.2} fill="none" stroke={on} strokeWidth={1.5} />
          <Path d="M12 1.8v2.6" stroke={color['hero-glow']} strokeWidth={2.2} strokeLinecap="round" />
          {size > 24 && <Path d="M22.2 12h-1.6M1.8 12h1.6M12 22.2v-1.6" stroke={on} strokeOpacity={0.55} strokeWidth={1.5} strokeLinecap="round" />}
          <Path d="M12 6.6 13.9 12 12 17.4 10.1 12Z" fill={on} />
        </Svg>
      </View>
    </LinearGradient>
  );
}
```
(`shadow.hero` / `shadow.button` are the token arrays; the D1 `Card` already converts a token shadow to RN/web style — reuse that helper, exported from `Card.tsx` as `shadowStyle(entry)`.)

`StatusCard`: `View` sheet bg, `radius.input`, padding 14 16, containing `KvRow kBold={title} value={<Chip variant="status" status sm label/>}` and a `Txt meta ink-2` line.

`AboutLockup` as specified in Interfaces.

- [ ] **Step 4: Run tests, commit**

```powershell
npx jest src/components/__tests__/settings-primitives
git add src/components
git commit -m "D3: Field, KvRow, StatusCard, Brand and AboutLockup"
```

---

### Task 2: Settings demo view models and the stack layout

**Files:**
- Create: `src/hooks/useSettingsDemo.ts`, `src/hooks/__tests__/useSettingsDemo.test.ts`, `config/providers.json`, `app/settings/_layout.tsx`
- Modify: `src/data/demo/fixture.ts` (add `bankSessions`, `syncRuns` rows if Stage 0 left them empty)

**Interfaces:**
- Produces one hook per screen group, all fixture-backed in demo mode and reading `settings`/`bankSessions`/`syncRuns`/`accounts` otherwise:
  ```ts
  export function useSettingsHub(): { rows: { key: HubKey; label: string; value: string; tile: { icon: IconName; color: string }; route: string; demoOnly?: boolean }[] };
  export type HubKey = 'server' | 'banks' | 'receipts' | 'mail' | 'ai' | 'import' | 'backup' | 'telegram' | 'notifications' | 'language' | 'diagnostics' | 'about';
  export function useBanks(): { summary: string; connections: { id: string; name: string; tileColor: string; icon: IconName; status?: { label: string; tone: 'fine' | 'tight' }; sub: string; route: string | null }[] };
  export function useBank(id: string): { name: string; validUntil: string; accounts: { name: string; kindLabel: string; ibanMasked: string; updated: string; balanceCents: number; goal?: string; inBudget: boolean }[]; requestsToday: string } | null;
  export function useReceiptSources(): { name: string; status?: string; sub: string; action?: { label: string; kind: 'logout' | 'login' | 'manage' } }[];
  export function useMail(): { mailboxes: { label: string; sub: string }[]; activeCount: number; senders: { name: string; initials: string; categoryKey: string; sub: string }[]; moreCount: number };
  export function useAiSettings(): { tasks: { key: 'categorise' | 'receiptVision' | 'itemKinds' | 'explain' | 'chat'; label: string; value: string }[]; keyMasked: string; providers: Provider[] };
  export function useBackup(): { folder: string; passphraseSet: boolean; includeReceipts: boolean; history: { label: string; size: string }[] };
  export function useNotificationSettings(): { quiet: { from: string; to: string }; kinds: { key: string; label: string; on: boolean }[]; previews: { app: string; title: string; body: string; action?: string }[] };
  export function useDiagnostics(): { requestsToday: string; runs: { job: string; sub: string; status: 'ok' | 'error' }[] };
  export function useLogLines(filter: 'all' | 'errors' | 'bank' | 'receipts' | 'ai'): { text: string; error: boolean }[]; // demo: the nine prototype lines; real: log.lines()
  export function useAbout(): { version: string; server: string };
  export interface Provider { id: string; displayName: string; base_url: string; key_hint: string; policy_url: string; models_endpoint: boolean; recommended: { text: string[]; vision: string[] } }
  ```

- [ ] **Step 1: Write the failing test**

```ts
import { hubRows } from '../useSettingsDemo';
test('hub rows follow the v2 order and mark server/telegram as demo-only', () => {
  const rows = hubRows({ demo: true, lang: 'nl' });
  expect(rows.map((r) => r.key)).toEqual(['server', 'banks', 'receipts', 'mail', 'ai', 'import', 'backup', 'telegram', 'notifications', 'language', 'diagnostics', 'about']);
  expect(rows.filter((r) => r.demoOnly).map((r) => r.key)).toEqual(['server', 'telegram']);
});
test('outside demo the server and telegram rows are not listed', () => {
  expect(hubRows({ demo: false, lang: 'nl' }).map((r) => r.key)).not.toContain('server');
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`hubRows()` is the pure function behind `useSettingsHub()`. Values are `t()` ids or composers: Server `t('verbonden-42-ms')`, Banken `t('2-koppelingen-1-verloopt')`, Bonnen `t('lidl-ah-jumbo')` (look up the exact slug of `Lidl ✓, AH ✓, Jumbo –`), E-mail `t('gmail-12-afzenders')`, AI `DeepSeek` (proper noun; render as a literal via `tr('DeepSeek')` which returns it unchanged), Importeren `CAMT`, Back-up `t('laatste-vandaag-14-02')`, Telegram `@kompas_mo_bot`, Meldingen `t('stil-22-00-07-00')`, Taal & thema `t('english-licht')` (`English, licht`), Diagnose empty, Over `t('kompas-0-1')`. Tiles: `contracten` settings-icon, `brand` bank, `uiteten` receipt, `openstaand` chat, `kleding` zap, `wonen` upload, `inkomen` shield, `vervoer` send, `potjes` bell, `vervoer` globe, `overig` activity, `brand` kompas.

`config/providers.json` per phone spec §4.2a with the four presets (`deepseek`, `gemini`, `openai`, `custom`), `recommended` patterns (`["chat","flash","mini"]` text, `["flash","vision","4o"]` vision) — patterns, not model ids.

`app/settings/_layout.tsx`: `<Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />`.

Fixture additions (Stage 0 may have left these empty): `bankSessions` rows for ABN AMRO (valid until 2027-03-12) and bunq (expires in 3 days), `syncRuns` rows: bank 14:02 inserted 3 skipped 0 ok; lidl 13:58 new 1 ok; ah 13:58 new 0 ok; bank 08:00 error `timeout after 30s`.

- [ ] **Step 4: Run tests, commit**

```powershell
npx jest src/hooks/__tests__/useSettingsDemo
git add src/hooks config app/settings/_layout.tsx src/data/demo/fixture.ts
git commit -m "D3: settings view models, provider presets, settings stack"
```

---

### Task 3: Hub, Server, Language & theme, About

**Files:**
- Create: `src/screens/settings/Hub.tsx`, `Server.tsx`, `Language.tsx`, `About.tsx`
- Modify: `app/settings/index.tsx`, `app/settings/server.tsx`, `app/settings/language.tsx`, `app/settings/about.tsx`, `tools/design-sync/tests/routes.json` (`settings`, `settings-server`, `settings-language`, `settings-about` → `done`)

References: `4-insights-settings.html` 132–152; `4c-extra-screens.html` 113–124, 201–226.

- [ ] **Step 1: Hub**

`ScreenHeader back={{ label: t('vandaag'), onPress: router.back }}`; title `t('instellingen')` (`Txt title`, margin-top 4); `List card` margin-top 16 of `ListRow` per `useSettingsHub().rows`, each with `tile`, `title`, `value` (13/18 ink-2, end-aligned, max 48 %), chevron → `router.push(route)`. Rows with `demoOnly` are included only when `useSession().demo` is true (the reference image shows them; the phone build hides them).

- [ ] **Step 2: Server** (demo-only content)

Header back `t('instellingen')`; title `t('server')`; paragraph `t('de-app-praat-met-je-eigen-kompas-server-over-tailscale-…')` (find the slug) meta ink-2 margin-top 8; `Field` `t('server-url')` value `https://kompas.tail4f2a.ts.net` ltr; `Field` `t('api-sleutel')` value `kp_••••••••••••••••7c1e` ltr; `Card` margin-top 16 padding 12 16 with `KvRow kBold={t('verbinding')} value={<Chip variant="status" status="fine" sm label={t('ok-42-ms')} />}` and meta `t('kompas-api-0-8-laatste-sync-14-02')`; `Button secondary` margin-top 20 `t('test-verbinding')` → toast `t('verbinding-ok-42-ms')`.

- [ ] **Step 3: Language & theme** (this one is real)

Header back; title `t('taal-thema')`; three `Field`-style groups using `.lbl` + `Segmented`:
- `t('taal')`: options `English`, `Nederlands`, `العربية` (proper names, not translated: render the literals through `tr()` which returns them unchanged); `value` = index of `session.lang`; `onChange` → `useSession.getState().set({ lang })`, and on native, when `dirOf(lang)` differs from `I18nManager.isRTL`, call `I18nManager.forceRTL(...)` then `Updates.reloadAsync()` from `expo-updates` (install with `npx expo install expo-updates`; on web nothing to reload, `AppProviders` already flips `document.dir`).
- `t('thema')`: `t('licht')`, `t('donker')`, `t('systeem')` → `set({ theme })`; `systeem` maps to `Appearance.getColorScheme() ?? 'light'` and is re-evaluated on `Appearance.addChangeListener` in `AppProviders` (add a `themeMode: 'light' | 'dark' | 'system'` field to the session store; `theme` stays the resolved value).
- `t('cijfers')`: `0 1 2 3` / `٠ ١ ٢ ٣`; the second option is inert (design decision: Western digits everywhere) and toasts `t('bedragen-en-datums-volgen-altijd-de-nederlandse-notatie-…')` (find the slug); the note paragraph with the same text sits below, margin-top 16.

Persist `lang`, `themeMode` in the `settings` table under keys `lang`, `themeMode` (repo `setSetting`); `AppProviders` reads them on start when no URL param overrides.

- [ ] **Step 4: About**

Header back; `AboutLockup`; `Card` margin-top 16 padding 14 16 centred: `Txt weight 500` `t('je-gegevens-blijven-op-je-telefoon')`, `Txt meta ink-2` `t('bank-bonnen-en-e-mail-worden-alleen-lokaal-verwerkt')`; `List card` margin-top 16: `ListRow` `t('versie')` value `0.1 (build 42)` (demo; real: `Constants.expoConfig.version` + `nativeBuildVersion` from `expo-constants`), `t('server')` value `Kompas.Api 0.8` (demo-only row, hidden outside demo), `t('licenties')` chevron, `t('privacy')` chevron (both toast `t('binnenkort')` if that id exists, else no-op).

- [ ] **Step 5: Visual loop, drift, commit**

Set the four ids to `done`; `npx playwright test -c tools/design-sync/playwright.config.ts visual -g "settings · |settings-server|settings-language|settings-about"` until green in EN/NL/AR. `npm run drift` → done count +4.
```powershell
git add app/settings src/screens/settings src/state src/components/AppProviders.tsx tools/design-sync/tests/routes.json package.json package-lock.json
git commit -m "D3: Settings hub, Server, Language & theme, About"
```

---

### Task 4: Banks, Add bank (AspspPicker), Bank accounts, consent and disconnect dialogs

**Files:**
- Create: `src/components/AspspPicker.tsx`, `src/screens/settings/Banks.tsx`, `BankAdd.tsx`, `Bank.tsx`
- Modify: `app/settings/banks/index.tsx`, `app/settings/banks/add.tsx`, `app/settings/banks/[id].tsx`, `src/components/dialogs/index.ts` (register `consent`, `disconnect`), `routes.json` (`settings-banks`, `settings-bank-add`, `settings-bank` → `done`)

References: `4c-extra-screens.html` 126–158; `4-insights-settings.html` 154–173; dialogs `5b-extra-sheets.html` 149, 151.

**Interfaces:**
- Produces:
  ```ts
  export function AspspPicker(p: { banks: { id: string; name: string; tileColor: string; linked?: boolean }[]; onPick: (id: string) => void }): JSX.Element; // List card of ListRow: Tile bank icon, name, optional Chip sm t('al-gekoppeld'), chevron
  ```

- [ ] **Step 1: Banks**

Header back `t('instellingen')`; title `t('banken')`; meta `t('2-koppelingen-3-rekeningen')`; `List card` margin-top 16 of 64 px rows (`ListRow` with `two` height): ABN AMRO (tile brand, chip fine sm `t('verbonden')`, sub `t('2-rekeningen-tot-12-mrt-bijgewerkt-14-02')`) → `/settings/banks/demo-abnamro`; bunq (tile `vers`, chip tight sm `t('verloopt-over-3-dagen')`, sub `t('1-rekening-vernieuw-toestemming')`) → same route with `demo-bunq`; `Geïmporteerd (CAMT)` (tile `overig` upload icon, sub `t('1-rekening-geen-koppeling')`, no route). `Button primary` margin-top 20 `t('voeg-bank-toe')` → `/settings/banks/add`; paragraph meta ink-2 margin-top 12 `t('je-logt-in-bij-je-bank-…')`.

- [ ] **Step 2: Add bank**

Header back `t('banken')`; title `t('kies-je-bank')`; `SearchField` margin-top 12 placeholder `t('zoek-een-bank-in-nederland')` filtering the list by name; `AspspPicker` margin-top 16 with the seven demo banks (ABN AMRO brand `linked`, ING `uiteten`, Rabobank `vervoer`, bunq `vers`, Revolut `kleding`, Triodos `inkomen`, ASN Bank `wonen`) → `openDialog('consent', { bank })`; paragraph `t('lijst-komt-live-van-de-aggregator-…')`. The consent `Dialog`: title composer `toBank(name)` (`Naar ING`), body composer `consentBody(name)` (`Je logt in bij ING in de browser. Kompas ziet alleen de rekeningen die je daar kiest, 180 dagen.`), actions `t('annuleren')` secondary, `t('doorgaan')` primary → close, `router.replace('/settings/banks')`, toast composer `bankLinked(name, 1)`. Phase 5 replaces the primary action with the real auth session.

- [ ] **Step 3: Bank accounts**

Header back `t('banken')`; title = bank name; `StatusCard` margin-top 16 title `ABN AMRO`, chip fine `t('verbonden')`, meta `t('toestemming-geldig-tot-12-mrt-2027')`; `SectionHeader t('rekeningen')`; `List card` of 64 px rows: l1 name (`t('betaalrekening')` / `t('spaarrekening')`) + kind chip sm (`t('betaal')` / `t('spaar')`), l2 `LtrText` `NL•• •••• 1234 · bijgewerkt 14:02 · € 1.812,40` (composer `accountLine(ibanMasked, time, cents, goal?)`, savings adds ` · doel Buffer`), right `Txt meta ink-2 t('meetellen')` + `Switch` (`inBudget`; in demo toggling only flips local state); meta margin-top 16 `t('bankverzoeken-vandaag-2-van-4')`; `Button secondary` margin-top 24 `t('vernieuw-toestemming')` → toast `t('opent-abn-amro-in-de-browser')`; paragraph margin-top 12 `t('je-logt-in-bij-abn-amro-kompas-ziet-alleen-je-betaalrekening-180-dagen')`; `Button text danger` margin-top 24 padding 0 `t('verbinding-verbreken')` → `openDialog('disconnect', { bank })`: title composer `disconnectBank(name)`, body `t('nieuwe-transacties-komen-niet-meer-binnen-je-bestaande-gegevens-blijven-bewaard')`, actions `t('annuleren')` secondary autofocus, `t('verbreken')` danger → toast `t('verbinding-verbroken')`.

- [ ] **Step 4: Visual loop, drift, commit**

Set the three ids to `done`; visual `-g "settings-bank"`; also compare `design/reference/en/dlg-consent.png` and `dlg-disconnect.png` by eye.
```powershell
git add app/settings/banks src/screens/settings src/components tools/design-sync/tests/routes.json
git commit -m "D3: Banks, Add bank, Bank accounts with consent and disconnect dialogs"
```

---

### Task 5: Receipt sources, WebView login, E-mail (SenderRow, mail dialogs)

**Files:**
- Create: `src/components/SenderRow.tsx`, `src/screens/settings/Receipts.tsx`, `WebViewLogin.tsx`, `Mail.tsx`
- Modify: `app/settings/receipts/index.tsx`, `app/settings/receipts/login/[source].tsx`, `app/settings/mail.tsx`, dialogs registry (`mail`, `mail-disconnect`), `routes.json` (`settings-receipts`, `settings-webview`, `settings-mail` → `done`)
- Install: `npx expo install react-native-webview`

References: `4-insights-settings.html` 175–202; `4c-extra-screens.html` 160–183; dialogs `5b-extra-sheets.html` 152–153.

**Interfaces:**
- Produces:
  ```ts
  export function SenderRow(p: { name: string; initials: string; categoryKey: string; sub: string; status: 'active' | 'proposed' | 'blocked' }): JSX.Element; // .row 56: Avatar, name 500, sub meta ink-2, Chip status sm (active → fine t('actief'))
  ```

- [ ] **Step 1: Receipt sources**

Header back `t('instellingen')`; title `t('bonnen')`; paragraph `t('elke-bron-levert-dezelfde-bon-…')` margin-top 8; `List card` margin-top 16 of 64 px rows from `useReceiptSources()`: Lidl Plus (chip fine `t('ingelogd')`, sub `t('laatste-sync-13-58-12-bonnen')`, text button `t('uitloggen')`), Albert Heijn (same with `t('laatste-sync-13-58-9-bonnen')`), Jumbo (sub `t('alleen-online-bestellingen')`, text button `t('inloggen')` → `/settings/receipts/login/jumbo`), Foto (chip `t('altijd-aan')`, sub `t('scan-met-de-camera-3-bonnen-deze-periode')`), E-mail (chip `t('verbonden')`, sub `t('bestellingen-van-goedgekeurde-afzenders-4-deze-periode')`, text button `t('beheer')` → `/settings/mail`). Text buttons toast in demo.

- [ ] **Step 2: WebView login** (no tab bar)

Header: sheet background with 1 px bottom rule; `IconButton`-style close (`x`) → `router.back()`; `Txt meta` flex 1 composer `loginAt(store)` (`Log in bij Jumbo; daarna keer je vanzelf terug.`). Body: on native `WebView` from `react-native-webview` with `source={{ uri: STORE_LOGIN_URL[source] }}` (Phase 7 supplies the URLs and the redirect interception; until then `about:blank`). On web and in demo mode render the placeholder frame: white area (`color.sheet`), padding-top 40, centred 300 px column: store name 22 px 700 in a store colour, two outlined boxes `t('e-mailadres')` / `t('wachtwoord')`, a full-width button `t('inloggen')` → `router.back()` + toast `t('jumbo-gekoppeld')`. The prototype paints the Jumbo yellow `#EEB717` and greys; those are third-party brand colours, not Kompas tokens — put them in `src/integrations/receipts/storeBrands.ts` as `{ jumbo: { name: 'Jumbo', color: '#EEB717', fg: '#222222' } }` with `// eslint-disable-line design` on each literal line and a comment that these mimic the store's own page; the drift check honours that marker.

- [ ] **Step 3: E-mail**

Header back; title `t('e-mail')`; paragraph `t('bestel-en-betaalbevestigingen-worden-aankopen-…')`; `SectionHeader t('mailboxen')` link `t('toevoegen')` → `openDialog('mail')`; `List card` with one 64 px row: `Tile openstaand chat`, l1 `Gmail · m•••••@gmail.com` (`LtrText`) + chip fine `t('verbonden')`, l2 `t('alleen-lezen-laatste-sync-13-58-4-nieuwe')`, right `Button text danger` `t('verbreek')` → `openDialog('mail-disconnect')`; `SectionHeader t('afzenders')` with right meta `t('12-actief')`; filter chips row margin-bottom 8: composer `activeCount(12)` pressed, `proposedCount(2)` → `/plan/confirm?filter=mail`, `blockedCount(1)`; `List card` of five `SenderRow`s (bol.com BC `kleding` `noreply@bol.com · 14 bestellingen`; Klarna KL `openstaand`; Coolblue CB `uiteten`; Netflix NF `abonnementen`; Tikkie TK `overig`) + a muted `… 7 meer` row (composer `moreCount(7)`); `SectionHeader t('privacy')` + `Card` padding 12 16 with the privacy paragraph `t('alleen-berichten-van-goedgekeurde-afzenders-worden-gelezen-…')`.

`mail` dialog: title `t('mailbox-toevoegen')`, body `t('alleen-lezen-kompas-verstuurt-verplaatst-of-verwijdert-nooit-mail')`, a `List` (margin 8 0) of rows `Gmail` → toast `t('gmail-gekoppeld-alleen-lezen')`, `Outlook / Microsoft 365` → toast `t('outlook-gekoppeld-alleen-lezen')`, `Andere (IMAP)` with value `t('alleen-server')` (inert), then `t('annuleren')` secondary. `Dialog` gains an optional `children` slot rendered between body and actions for this. `mail-disconnect`: title `t('mailbox-verbreken')`, body `t('de-toegang-wordt-ingetrokken-…')`, `t('annuleren')` autofocus, `t('verbreken')` danger → toast `t('mailbox-verbroken')`.

- [ ] **Step 4: Visual loop, drift, commit**

Set the three ids to `done`; visual `-g "settings-receipts|settings-webview|settings-mail"`; eye-check `dlg-mail.png`, `dlg-mail-disconnect.png`.
```powershell
git add app/settings src/screens/settings src/components src/integrations tools/design-sync/tests/routes.json package.json package-lock.json
git commit -m "D3: Receipt sources, WebView login, E-mail settings"
```

---

### Task 6: AI (ProviderPicker, AiTest sheets), Import, Backup (restore dialog)

**Files:**
- Create: `src/screens/settings/Ai.tsx`, `Import.tsx`, `Backup.tsx`, `src/components/sheets/ProviderPicker.tsx`, `src/components/sheets/AiTest.tsx`
- Modify: `app/settings/ai.tsx`, `app/settings/import.tsx`, `app/settings/backup.tsx`, sheets registry (`provider`, `ai-test`), dialogs registry (`restore`), `routes.json` (`settings-ai`, `settings-import`, `settings-backup` → `done`)

References: `4-insights-settings.html` 204–254; sheets `5b-extra-sheets.html` 119–146; dialog line 148; phone spec §4.2a, §16.1.

- [ ] **Step 1: AI**

Header back; title `t('ai')`; privacy paragraph `t('kompas-stuurt-alleen-winkelnamen-artikelnamen-en-bonfoto-s-naar-de-ai-aanbieder-…')` (this is the verbatim privacy line from §4.2a; the slug exists because the prototype renders it); `SectionHeader t('per-taak')`; `List card` of `ListRow`s from `useAiSettings().tasks`: `t('categoriseren')` value `DeepSeek · deepseek-chat` → `openSheet('provider', { task: 'categorise' })`, `t('bonnen-lezen')` `OpenRouter · gemini-flash`, `t('artikelen-indelen')` `DeepSeek`, `t('uitleg')` `DeepSeek`, `t('chat')` `Ollama (LAN)` (values are provider display names + model ids, rendered as `LtrText`, not translated); `SectionHeader t('aanbieders')`; `Field` `t('deepseek-api-sleutel')` readOnly value `sk-••••••••••••••••4f2a` ltr; `Button secondary` margin-top 16 `t('test')` → `openSheet('ai-test')`.

`ProviderPicker` sheet: title = task label; `.lbl t('aanbieder')` + `Segmented` of `providers.json` display names (DeepSeek, Google Gemini, OpenAI, Anders) — the prototype shows `DeepSeek / OpenRouter / Ollama (LAN) / Custom`; the spec §4.2a presets win, and the reference `sh-provider.png` is eye-checked only, so record the difference in the PR as a prototype update request (AGENTS.md §5); `Field` `t('model')` value `deepseek-chat` ltr; `Field` composer `apiKeyFor('DeepSeek')` (`API-sleutel (DeepSeek)`) secure; sticky `btn-row`: `t('opslaan')` primary → close + toast `t('opgeslagen')`, `t('test')` secondary → close, `openSheet('ai-test')`. Phase 1 wires `GET {base_url}/models` and SecureStore.

`AiTest` sheet: title `t('test-categoriseren')`; meta `DeepSeek · deepseek-chat · ` + `t('50-transacties-uit-de-testset')`; a paper-bg card (no shadow, padding 14 16) with `KvRow` value `94 %` (`Txt amount-l`) + chip fine sm `t('goed')` and meta `t('47-van-50-juist-1-8-s-gemiddeld-eur-0-002-per-100')`; `SectionHeader t('fout-ingedeeld')`; `List` of three rows (name 500 + l2 `Boodschappen → verwacht Koffie & snacks` composer `expectedCategory(got, expected)`); sticky `t('sluiten')` secondary.

- [ ] **Step 2: Import**

Header back; title `t('importeren')`; paragraph `t('download-een-camt-053-bestand-in-de-abn-amro-app-overzichten-downloaden-en-kies-het-hier')`; `Button primary` margin-top 24 `t('kies-camt-bestand')`; result area margin-top 24. In demo mode the button runs the prototype's `runImport()` sequence (read `7-js.html`, `grep -n runImport`): a progress line `t('bestand-lezen')` → `t('1-842-nieuw-0-dubbel-2-rekeningen')` → `t('categorieen-toewijzen')` → `t('categorieen-toegewezen-14-vaste-lasten-gevonden')` with a `Button secondary` `t('naar-vandaag')` → `/`. Model it as a `useImportDemo()` state machine with `setTimeout` steps of 700 ms; Phase 1 replaces it with `expo-document-picker` + the CAMT parser. The reference image shows the idle state.

- [ ] **Step 3: Backup**

Header back; title `t('back-up')`; `List card` margin-top 16: `ListRow t('map')` value `Downloads/Kompas` chevron (Phase 4: SAF picker), `ListRow t('wachtwoordzin')` value `t('ingesteld')` chevron, `Switch` row `t('bonnen-meenemen')` on; `Button primary` margin-top 24 `t('nu-back-uppen')` → toast `t('back-up-gemaakt-4-2-mb')`; `SectionHeader t('laatste-back-ups')`; `List card` of rows `vandaag 14:02` / `4,2 MB`, `gisteren 14:00` / `4,1 MB`, `11 sep` / `4,1 MB` (labels via `relativeDay` + time, sizes `LtrText`); `Button secondary` margin-top 24 `t('herstellen')` → `openDialog('restore')`: title `t('back-up-herstellen')`, body composer `restoreBody('gisteren 14:00')` (`Dit vervangt alle gegevens op deze telefoon met de back-up van gisteren 14:00.`), `t('annuleren')` secondary autofocus, `t('herstellen')` danger → toast `t('hersteld')`.

- [ ] **Step 4: Visual loop, drift, commit**

Set the three ids to `done`; visual `-g "settings-ai|settings-import|settings-backup"`; eye-check `sh-provider.png`, `sh-ai-test.png`, `dlg-restore.png`.
```powershell
git add app/settings src/screens/settings src/components tools/design-sync/tests/routes.json
git commit -m "D3: AI provider settings, Import, Backup"
```

---

### Task 7: Notifications (QuietHours sheet, NotificationCard previews) and Telegram

**Files:**
- Create: `src/screens/settings/Notifications.tsx`, `Telegram.tsx`, `src/components/sheets/QuietHours.tsx`, `src/components/NotificationCard.tsx` (only if absent after D2)
- Modify: `app/settings/notifications.tsx`, `app/settings/telegram.tsx`, sheets registry (`quiet`), `routes.json` (`settings-notifications`, `settings-telegram` → `done`)

References: `4-insights-settings.html` 256–285; `4c-extra-screens.html` 185–199; sheet `5b-extra-sheets.html` 108–117; CSS `.notif` 411–416; phone spec §12 (channels, quiet hours 22:00–07:00, `/mute` 24 h).

**Interfaces:**
- Produces (if not from D2):
  ```ts
  export function NotificationCard(p: { app: string; title: string; body: string; action?: string }): JSX.Element; // sheet bg, radius 16, padding 12 14, margin-top 12, shadow.card; app line 12 px ink-2 with a 16 px gradient square (radius 5) before it; title 600 margin-top 2; body 14/20 ink-2; action brand 14 600 margin-top 6
  ```

- [ ] **Step 1: Write the failing test**

```tsx
import { render } from '@testing-library/react-native';
import { NotificationCard } from '../NotificationCard';
test('renders app line, title, body and optional action', () => {
  const { getByText, queryByText } = render(<NotificationCard app="Kompas · nu" title="€ 23 vandaag" body="Nog 11 dagen." />);
  expect(getByText('€ 23 vandaag')).toBeTruthy(); expect(queryByText('Beslissen')).toBeNull();
});
```
Run → FAIL (or skip this step if D2 already ships `NotificationCard` with the interface above).

- [ ] **Step 2: Notifications**

Header back; title `t('meldingen')`; `List card` margin-top 16 with `ListRow t('stille-uren')` value `22:00 – 07:00` (`LtrText`) chevron → `openSheet('quiet')`; `SectionHeader t('soorten')`; `List card` of six `Switch` rows from `useNotificationSettings().kinds`: `t('dagelijks-dagbudget')` on, `t('vaste-lasten')` on, `t('salaris-sparen')` on, `t('wensen-weekoverzicht')` on, `t('contracten')` off, `t('bank')` on (toggles persist to `settings.notifications.kinds` via `setSetting`; Phase 6a reads them in the scheduler); `Button secondary` margin-top 24 `t('demp-24-uur')` → toast composer `mutedUntil('morgen 14:02')` and `setSetting('notifications.mutedUntil', now + 24 h)`; `SectionHeader t('zo-zien-ze-eruit')`; nine `NotificationCard`s from `useNotificationSettings().previews` with the prototype texts (`Kompas · nu` / `€ 23 vandaag` / `Nog 11 dagen tot salaris. Vaste lasten zijn gedekt.`; `Kompas · 08:00` / `Sneakers € 80 — beslis nu` / `Past nu binnen je dagbudget (€ 23).` / `Beslissen`; … all nine, ids looked up in `design/strings.json`).

`QuietHours` sheet: title `t('stille-uren')`; meta `t('geen-meldingen-behalve-komt-in-de-knel-en-bankkoppeling-verlopen')`; `Field t('van')` value `22:00` ltr; `Field t('tot')` value `07:00` ltr; sticky `t('opslaan')` primary → `setSetting('notifications.quiet', { from, to })`, close, toast `t('opgeslagen')`.

- [ ] **Step 3: Telegram** (demo-only content)

Header back; title `t('telegram')`; paragraph `t('meldingen-en-snelle-opdrachten-via-je-eigen-bot-…')`; `StatusCard` margin-top 16 title `@kompas_mo_bot` (`LtrText`), chip fine `t('verbonden')`, meta `t('chat-id-4812-laatste-bericht-vandaag-08-00')`; `Field t('bot-token')` value `7301••••••••••••:AAH••••••••••` ltr; `List card` margin-top 16 with `Switch` rows `t('meldingen-via-telegram')` on and `t('opdrachten-toestaan')` (sub `/check, /wish, /cash, /review` as `LtrText` meta) on; `Button secondary` margin-top 20 `t('stuur-testbericht')` → toast `t('testbericht-verstuurd')`.

- [ ] **Step 4: Visual loop, drift, commit**

Set the two ids to `done`; visual `-g "settings-notifications|settings-telegram"`; eye-check `sh-quiet.png`.
```powershell
git add app/settings src/screens/settings src/components tools/design-sync/tests/routes.json
git commit -m "D3: Notifications with quiet hours and previews, Telegram"
```

---

### Task 8: Diagnostics (demo toggle) and Log viewer

**Files:**
- Create: `src/components/LogViewer.tsx`, `src/screens/settings/Diagnostics.tsx`, `Log.tsx`, `src/components/__tests__/LogViewer.test.tsx`
- Modify: `app/settings/diagnostics/index.tsx`, `app/settings/diagnostics/log.tsx`, `src/state/session.ts` (persist `demo` on native), `routes.json` (`settings-diagnostics`, `settings-log` → `done`)

References: `4-insights-settings.html` 287–302; `4c-extra-screens.html` 228–246; phone spec §4.1 (logger, Diagnostics), §4.2a (call counter).

**Interfaces:**
- Produces:
  ```ts
  export function LogViewer(p: { lines: { text: string; error: boolean }[] }): JSX.Element; // Card margin-top 12 padding 12 14; monospace 12/18 ink-2 (Platform.select({ web: 'ui-monospace, Consolas, monospace', android: 'monospace', ios: 'Menlo' })); direction ltr, textAlign left; error lines in color.over
  ```

- [ ] **Step 1: Write the failing test**

```tsx
import { render } from '@testing-library/react-native';
import { LogViewer } from '../LogViewer';
test('error lines are marked and the block is LTR', () => {
  const { getByText, getByTestId } = render(<LogViewer lines={[{ text: 'ok line', error: false }, { text: 'ERROR timeout', error: true }]} />);
  expect(getByText('ERROR timeout').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ color: expect.any(String) })]));
  expect(getByTestId('log-viewer').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ direction: 'ltr' })]));
});
```
Run → FAIL.

- [ ] **Step 2: Implement `LogViewer`, then Diagnostics**

Header back `t('instellingen')`; title `t('diagnose')`; meta `t('bankverzoeken-vandaag-2-van-4')`; `SectionHeader t('synchronisaties')`; `List card` of 64 px rows from `useDiagnostics().runs`: name (`t('bank')`, `Lidl Plus`, `Albert Heijn`, `t('bank')`) + l2 (`t('14-02-3-nieuw-0-dubbel')`, `t('13-58-1-bon')`, `t('13-58-0-bonnen')`, `t('08-00-time-out-na-30-s')`) + right `Chip status sm` (`fine` `t('ok')` / `over` `t('fout')`); `Button secondary` margin-top 24 `t('bekijk-logboek')` → `/settings/diagnostics/log`; `Button text` margin-top 8 full width `t('exporteer-logboek')` → toast `t('logboek-geexporteerd')` (Phase 1: share `log.lines()` as a file via `expo-sharing`).

Below the runs list add a `List card` with one `Switch` row `t('demo-data')` (add the id via the design-change path if absent; it is a phone-only control and may be placed under the runs list without changing the reference, because the demo reference is captured with this row present only if the prototype shows it — it does not, so render the row **only when `Platform.OS !== 'web'`**). Toggling calls `useSession.getState().set({ demo })`, persists it to `AsyncStorage` key `kompas.demo` (`npx expo install @react-native-async-storage/async-storage`; read at startup in `session.ts` before the URL params are applied), then triggers the `DemoGate` re-seed (it already reacts to `demo` changes) and `router.replace('/')`.

Outside demo mode `useDiagnostics()` reads `syncRuns` (last 20) and `settings.ai.callCount`; add the call counter line under the requests line as `composer aiCalls(n)` when the setting exists.

- [ ] **Step 3: Log viewer**

Header back `t('diagnose')`; title `t('logboek')`; filter chips margin-top 12: `t('alles')` pressed, `t('fouten')`, `t('bank')`, `t('bonnen')`, `t('ai')` → `useLogLines(filter)`; `LogViewer` with the nine demo lines (the `08:00:31 bank.sync abnamro ERROR timeout after 30s` line marked `error`); outside demo, `log.lines()` filtered by level/prefix (`bank.`, `receipts.`, `ai.`); `Button secondary` margin-top 20 `t('exporteer-logboek')` → toast.

- [ ] **Step 4: Visual loop, drift, commit**

Set the two ids to `done`; visual `-g "settings-diagnostics|settings-log"`.
```powershell
git add app/settings src/screens/settings src/components src/state src/hooks tools/design-sync/tests/routes.json package.json package-lock.json
git commit -m "D3: Diagnostics with demo toggle, Log viewer"
```

---

### Task 9: Stage exit — all 61 done, CI visual job, PR

**Files:**
- Modify: `.github/workflows/design-drift.yml`, `tools/design-sync/README.md`, `docs/agent-kickoff-prompt.md` (one line: "all 61 screens are implemented; new work is feature phases")

- [ ] **Step 1: Full verification**

Run: `npm run typecheck && npm test && npm run drift` → Expected: green, and `routes.json complete: 61 of 61 screens done, 0 planned`.
Run: `npx playwright test -c tools/design-sync/playwright.config.ts` (app on 8081) → Expected: 183 passed, 0 skipped.

- [ ] **Step 2: Native smoke**

`npx expo run:android --device`: Settings → Diagnostics → Demo data on → Today shows the demo figures; Settings → Taal & thema → العربية reloads into RTL; Licht/Donker switch applies immediately; back to English.

- [ ] **Step 3: CI**

In `.github/workflows/design-drift.yml` the `visual` job (enabled in Stage 0) must now run without `KOMPAS_ALL`; remove any `continue-on-error` left from Stage 0 and make `drift` fail when the done count is below 61: add a step `run: node -e "const r=require('./tools/design-sync/tests/routes.json').screens;const p=Object.values(r).filter(v=>v.status!=='done').length;if(p){console.error(p+' screens not done');process.exit(1)}"`. Update `tools/design-sync/README.md`: the map is complete; a new prototype screen must be added to `routes.json` and implemented in the same PR.

- [ ] **Step 4: PR**

Title "D3: Settings (17 screens) — all 61 screens done". Description: the 17 ids, drift-check output, visual summary (183 passed), the prototype update requests raised in this stage (ProviderPicker preset names per §4.2a; `demo-data` string id if it was added; store brand colours kept out of tokens by design), and the note that Server and Telegram rows are demo-only.

```powershell
git add .github tools/design-sync/README.md docs/agent-kickoff-prompt.md
git commit -m "D3: stage exit — 61 of 61 screens done, CI enforces the map"
git push
```

# Kompas Stage 0 — Scaffold Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An installable Expo app at the repo root that renders any of the 61 prototype routes as a stub, in three languages, on a seeded demo database with a fixed clock, with the Playwright visual test and the drift check running against it.

**Architecture:** Expo (dev build, expo-router) at the repository root. `src/` holds engine, data, i18n runtime and helpers as described in `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §2. Demo mode is selected by URL (`?demo=1`) or a Diagnostics toggle, seeds `kompas-demo.db` from fixture modules and injects a fixed clock. Nothing in this stage draws a real screen; D1–D3 do that.

**Tech Stack:** Expo SDK 57 (latest stable at plan time; use whatever `npx create-expo-app@latest` gives and record it in `docs/DECISIONS.md`), TypeScript strict, expo-router, expo-sqlite (+ wasm on web), drizzle-orm + drizzle-kit, zustand, @tanstack/react-query, react-native-svg, expo-font with IBM Plex Sans / IBM Plex Sans Arabic, jest-expo, Playwright (already in `tools/design-sync/`).

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` (sections §2, §3, §6 Stage 0, §7). Read `AGENTS.md` first.

## Global Constraints

- No hex or rgb literals outside `theme/` and `design/` (`node tools/design-sync/check-drift.mjs` fails otherwise). Import from `theme/tokens.ts`.
- No inline user-facing text in JSX. Static strings: `t('<id>')` with ids from `i18n/nl.json`. Composed strings: a named function in `src/i18n/compose.ts` (the only file allowed to contain Dutch literals) wrapped in `tr()`.
- Three languages always: `en` default, `nl`, `ar` (RTL). Amounts, dates, IBANs never mirror. Western digits, Dutch number format `€ 1.234,56`.
- Money is integer cents everywhere. Dates are `yyyy-MM-dd` strings; timestamps ISO-8601 UTC.
- `src/engine/` and `src/normalise/` import nothing from `src/data/`, `src/integrations/` or React. Every date-dependent function takes `now: Date`.
- Never edit `theme/`, `i18n/`, `design/` by hand; never delete an entry from `tools/design-sync/tests/routes.json`.
- Commit after every task with the attribution lines from the session's system reminder.
- Every route accepts `?lang=en|nl|ar`, `?demo=1`, `?state=<name>`.

## File structure created by this stage

```
package.json · app.json · tsconfig.json · babel.config.js · metro.config.js · drizzle.config.ts · jest.config.js
app/_layout.tsx                      root layout: fonts, query client, session from URL, db provider
app/(tabs)/_layout.tsx               tab bar shell (stub; real TabBar in D1)
app/(tabs)/index.tsx … + 55 more     one file per route in routes.json (generated stubs)
src/state/session.ts                 zustand: lang, theme, demo, state
src/i18n/index.ts                    t(), tr(), useLang(), dir()
src/i18n/compose.ts                  named composers (Dutch templates) — grows in D1–D3
src/lib/money.ts · dates.ts · clock.ts · log.ts · theme.ts
src/data/schema.ts                   Drizzle schema (phone spec §6)
src/data/db.ts                       getDb(), openDemoDb()
src/data/migrations/                 drizzle-kit output (checked in)
src/data/demo/fixture.ts             §11.2 + prototype 7-js.html values as rows
src/data/demo/states.ts              overlays: setup, payday, negative, nopayday, empty
src/data/demo/seed.ts                seedDemo()
src/engine/cycle.ts · budget.ts      core quantities used by Today (hardened in Phase 3)
src/engine/__tests__/                cycle.test.ts, budget.test.ts, demo.test.ts
src/components/ScreenStub.tsx        placeholder used by generated routes
tools/design-sync/audit-strings.mjs  string audit (decision 8)
docs/DECISIONS.md                    owner answers (phone spec §20) + SDK versions
.github/workflows/design-drift.yml   visual job enabled
```

---

### Task 1: Expo project at the repo root

**Files:**
- Create: `package.json`, `app.json`, `tsconfig.json`, `babel.config.js`, `metro.config.js`, `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx`, `assets/` (icon placeholders from the template)
- Modify: `.gitignore` (append Expo entries)

**Interfaces:**
- Produces: a running Expo web app at `http://localhost:8081` and `npm run web`, `npm run android`, `npm run test`, `npm run typecheck` scripts.

- [ ] **Step 1: Generate a template in a scratch folder and move it in**

```powershell
cd C:\Work\Kompas
npx create-expo-app@latest _init --template blank-typescript --no-install
Move-Item _init\package.json .; Move-Item _init\app.json .; Move-Item _init\tsconfig.json .; Move-Item _init\assets .
Get-Content _init\.gitignore | Add-Content .gitignore
Remove-Item -Recurse -Force _init
```

- [ ] **Step 2: Install the stage's dependencies**

```powershell
npm install
npx expo install expo-router react-native-screens react-native-safe-area-context expo-linking expo-constants expo-status-bar expo-sqlite expo-font expo-localization react-native-svg react-native-web react-dom @expo/metro-runtime
npm install drizzle-orm zustand @tanstack/react-query zod @expo-google-fonts/ibm-plex-sans @expo-google-fonts/ibm-plex-sans-arabic
npm install -D drizzle-kit babel-plugin-inline-import jest jest-expo @types/jest @testing-library/react-native wait-on
```

- [ ] **Step 3: Configure `package.json` scripts and jest**

Replace the `scripts` and add `jest` in `package.json`:

```json
{
  "main": "expo-router/entry",
  "scripts": {
    "start": "expo start",
    "web": "expo start --web --port 8081",
    "android": "expo run:android",
    "typecheck": "tsc --noEmit",
    "test": "jest",
    "drift": "node tools/design-sync/check-drift.mjs",
    "visual": "playwright test -c tools/design-sync/playwright.config.ts",
    "db:generate": "drizzle-kit generate"
  },
  "jest": { "preset": "jest-expo", "testPathIgnorePatterns": ["/node_modules/", "/tools/"] }
}
```

- [ ] **Step 4: Write `app.json`**

```json
{
  "expo": {
    "name": "Kompas",
    "slug": "kompas",
    "scheme": "kompas",
    "version": "0.1.0",
    "orientation": "portrait",
    "userInterfaceStyle": "automatic",
    "newArchEnabled": true,
    "android": { "package": "nl.kompas.app", "adaptiveIcon": { "foregroundImage": "./assets/adaptive-icon.png", "backgroundColor": "#2557D6" } },
    "ios": { "bundleIdentifier": "nl.kompas.app", "supportsTablet": false },
    "web": { "bundler": "metro", "output": "single", "favicon": "./assets/favicon.png" },
    "plugins": [
      ["expo-router", { "headers": { "Cross-Origin-Embedder-Policy": "credentialless", "Cross-Origin-Opener-Policy": "same-origin" } }],
      "expo-sqlite",
      "expo-font",
      "expo-localization"
    ],
    "experiments": { "typedRoutes": true }
  }
}
```

(The `backgroundColor` hex in `app.json` is allowed: the drift check only scans `.ts/.tsx/.js/.jsx/.css`.)

- [ ] **Step 5: Write `tsconfig.json`, `babel.config.js`, `metro.config.js`**

`tsconfig.json`:
```json
{
  "extends": "expo/tsconfig.base",
  "compilerOptions": {
    "strict": true,
    "resolveJsonModule": true,
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"], "@theme": ["theme/tokens.ts"], "@i18n/*": ["i18n/*"] }
  },
  "include": ["**/*.ts", "**/*.tsx", ".expo/types/**/*.ts", "expo-env.d.ts"],
  "exclude": ["node_modules", "tools", "prototype"]
}
```

`babel.config.js`:
```js
module.exports = function (api) {
  api.cache(true);
  return { presets: ['babel-preset-expo'], plugins: [['inline-import', { extensions: ['.sql'] }]] };
};
```

`metro.config.js`:
```js
const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
config.resolver.sourceExts.push('sql');
config.resolver.assetExts.push('wasm');
// expo-sqlite on web needs SharedArrayBuffer → cross-origin isolation headers on the dev server
config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  return middleware(req, res, next);
};
module.exports = config;
```

- [ ] **Step 6: Minimal root layout and one tab**

`app/_layout.tsx`:
```tsx
import { Stack } from 'expo-router';
export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
```

`app/(tabs)/_layout.tsx`:
```tsx
import { Tabs } from 'expo-router';
export default function TabsLayout() {
  return <Tabs screenOptions={{ headerShown: false }} />;
}
```

`app/(tabs)/index.tsx`:
```tsx
import { View, Text } from 'react-native';
export default function Today() {
  return <View testID="screen-today"><Text>{'today'}</Text></View>;
}
```

- [ ] **Step 7: Verify it runs on web and typechecks**

Run: `npm run typecheck` → Expected: no errors.
Run: `npm run web` in a second terminal, open `http://localhost:8081/` → Expected: the word "today".
Run: `npm run drift` → Expected: `no drift` (the stub's `{'today'}` is not matched by the inline-text heuristic).

- [ ] **Step 8: Commit**

```powershell
git add -A
git commit -m "Stage 0: Expo project skeleton at repo root"
```

---

### Task 2: Session store and URL parameters

**Files:**
- Create: `src/state/session.ts`, `src/state/__tests__/session.test.ts`
- Modify: `app/_layout.tsx`

**Interfaces:**
- Produces:
  ```ts
  export type Lang = 'en' | 'nl' | 'ar';
  export type ThemeName = 'light' | 'dark';
  export interface Session { lang: Lang; theme: ThemeName; demo: boolean; state: string | null;
    set(patch: Partial<Omit<Session, 'set'>>): void }
  export const useSession: UseBoundStore<StoreApi<Session>>;
  export function sessionFromParams(p: Record<string, string | string[] | undefined>): Partial<Session>;
  ```

- [ ] **Step 1: Write the failing test**

`src/state/__tests__/session.test.ts`:
```ts
import { sessionFromParams, useSession } from '../session';

test('parses lang, demo and state from URL params', () => {
  expect(sessionFromParams({ lang: 'ar', demo: '1', state: 'setup' })).toEqual({ lang: 'ar', demo: true, state: 'setup' });
});
test('ignores unknown lang and missing values', () => {
  expect(sessionFromParams({ lang: 'xx' })).toEqual({});
});
test('store defaults to en, light, no demo', () => {
  const s = useSession.getState();
  expect([s.lang, s.theme, s.demo, s.state]).toEqual(['en', 'light', false, null]);
});
```

- [ ] **Step 2: Run it**

Run: `npx jest src/state` → Expected: FAIL, cannot find module `../session`.

- [ ] **Step 3: Implement**

`src/state/session.ts`:
```ts
import { create } from 'zustand';

export type Lang = 'en' | 'nl' | 'ar';
export type ThemeName = 'light' | 'dark';
export interface Session {
  lang: Lang; theme: ThemeName; demo: boolean; state: string | null;
  set(patch: Partial<Omit<Session, 'set'>>): void;
}
const LANGS: Lang[] = ['en', 'nl', 'ar'];

export const useSession = create<Session>((set) => ({
  lang: 'en', theme: 'light', demo: false, state: null,
  set: (patch) => set(patch),
}));

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function sessionFromParams(p: Record<string, string | string[] | undefined>): Partial<Omit<Session, 'set'>> {
  const out: Partial<Omit<Session, 'set'>> = {};
  const lang = one(p.lang);
  if (lang && (LANGS as string[]).includes(lang)) out.lang = lang as Lang;
  if (one(p.demo) === '1') out.demo = true;
  const state = one(p.state);
  if (state) out.state = state;
  const theme = one(p.theme);
  if (theme === 'dark' || theme === 'light') out.theme = theme;
  return out;
}
```

- [ ] **Step 4: Wire into the root layout**

`app/_layout.tsx`:
```tsx
import { Stack, useGlobalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { sessionFromParams, useSession } from '@/state/session';

export default function RootLayout() {
  const params = useGlobalSearchParams();
  const set = useSession((s) => s.set);
  useEffect(() => { set(sessionFromParams(params as Record<string, string | string[] | undefined>)); }, [params, set]);
  return <Stack screenOptions={{ headerShown: false }} />;
}
```

- [ ] **Step 5: Run tests and typecheck**

Run: `npx jest src/state && npm run typecheck` → Expected: 3 passed, no type errors.

- [ ] **Step 6: Commit**

```powershell
git add src/state app/_layout.tsx
git commit -m "Stage 0: session store fed from URL parameters"
```

---

### Task 3: i18n runtime — `t()`, `tr()`, direction

**Files:**
- Create: `src/i18n/index.ts`, `src/i18n/compose.ts`, `src/i18n/__tests__/i18n.test.ts`

**Interfaces:**
- Consumes: `i18n/en.json`, `i18n/nl.json`, `i18n/ar.json` (id → text), `i18n/patterns.json` (`{ source: "/regex/flags", en, ar }[]`), `useSession`.
- Produces:
  ```ts
  export function t(id: string, lang?: Lang): string;      // static string by id; falls back to nl, then the id
  export function tr(nl: string, lang?: Lang): string;     // composed Dutch sentence → lang via dictionary-by-value then patterns
  export function useT(): { t: (id: string) => string; tr: (nl: string) => string; lang: Lang; dir: 'ltr' | 'rtl' };
  export function dirOf(lang: Lang): 'ltr' | 'rtl';
  ```
- `src/i18n/compose.ts` exports named composers, e.g. `toConfirm(n: number): string` returning `tr(\`${n} te bevestigen\`)`. This file is the only place Dutch literals may appear in `src/`. (The drift check skips directories named `i18n`.)

- [ ] **Step 1: Write the failing tests**

`src/i18n/__tests__/i18n.test.ts`:
```ts
import { t, tr, dirOf } from '../index';
import { toConfirm } from '../compose';

test('t returns the language text by id', () => {
  expect(t('vandaag', 'en')).toBe('Today');
  expect(t('vandaag', 'nl')).toBe('Vandaag');
  expect(t('vandaag', 'ar')).not.toBe('Vandaag');
});
test('t falls back to Dutch, then to the id', () => {
  expect(t('no-such-id', 'en')).toBe('no-such-id');
});
test('tr translates a composed sentence through patterns', () => {
  expect(tr('3 te bevestigen', 'en')).toBe('3 to confirm');
  expect(tr('3 te bevestigen', 'nl')).toBe('3 te bevestigen');
  expect(tr('gezien 3×, laatste 11 sep', 'en')).toBe('seen 3×, last 11 Sep');
});
test('tr translates an exact dictionary value', () => {
  expect(tr('Vrij te besteden', 'en')).toBe('Safe to spend');
});
test('composers are thin', () => {
  expect(toConfirm(3, 'en')).toBe('3 to confirm');
});
test('direction', () => { expect(dirOf('ar')).toBe('rtl'); expect(dirOf('nl')).toBe('ltr'); });
```

- [ ] **Step 2: Run it**

Run: `npx jest src/i18n` → Expected: FAIL, module not found.

- [ ] **Step 3: Implement `src/i18n/index.ts`**

```ts
import en from '@i18n/en.json';
import nl from '@i18n/nl.json';
import ar from '@i18n/ar.json';
import patterns from '@i18n/patterns.json';
import { useSession, type Lang } from '@/state/session';

type Dict = Record<string, string>;
const DICT: Record<Lang, Dict> = { en, nl, ar };

// Dutch value → id, so tr() can translate an exact Dutch sentence without knowing its id.
const NL_TO_ID = new Map<string, string>(Object.entries(nl as Dict).map(([id, v]) => [v, id]));

type Rule = { re: RegExp; en: string; ar: string };
const RULES: Rule[] = (patterns as { source: string; en: string; ar: string }[]).map((p) => {
  const m = /^\/(.*)\/([a-z]*)$/s.exec(p.source)!;
  return { re: new RegExp(m[1], m[2]), en: p.en, ar: p.ar };
});

export function dirOf(lang: Lang): 'ltr' | 'rtl' { return lang === 'ar' ? 'rtl' : 'ltr'; }

export function t(id: string, lang: Lang = useSession.getState().lang): string {
  return DICT[lang][id] ?? DICT.nl[id] ?? id;
}

export function tr(nlText: string, lang: Lang = useSession.getState().lang): string {
  if (lang === 'nl') return nlText;
  const id = NL_TO_ID.get(nlText);
  if (id && DICT[lang][id]) return DICT[lang][id];
  for (const r of RULES) {
    r.re.lastIndex = 0;
    if (r.re.test(nlText)) { r.re.lastIndex = 0; return nlText.replace(r.re, lang === 'ar' ? r.ar : r.en); }
  }
  // Month abbreviations and other single tokens inside a sentence.
  return nlText.replace(/[A-Za-zÀ-ÿ&+.'’-]+(?: [A-Za-zÀ-ÿ&+.'’-]+)*/g, (w) => {
    const wid = NL_TO_ID.get(w); return wid && DICT[lang][wid] ? DICT[lang][wid] : w;
  });
}

export function useT() {
  const lang = useSession((s) => s.lang);
  return { lang, dir: dirOf(lang), t: (id: string) => t(id, lang), tr: (s: string) => tr(s, lang) };
}
```

If a pattern in `patterns.json` uses a replacer function in the prototype (`(m,a,b,c,d)=>…`), `gen-strings.mjs` will have emitted it as a string; such rules are skipped here and handled by a dedicated composer in `compose.ts` (see the audit in Task 9).

- [ ] **Step 4: Implement `src/i18n/compose.ts`**

```ts
// The only file under src/ that may contain Dutch literals. Every composed sentence
// the UI shows is a named function here, so the string audit can list them.
import { tr } from './index';
import type { Lang } from '@/state/session';

export const toConfirm = (n: number, lang?: Lang) => tr(`${n} te bevestigen`, lang);
export const seenTimes = (n: number, lastDay: string, lang?: Lang) => tr(`gezien ${n}×, laatste ${lastDay}`, lang);
```

- [ ] **Step 5: Run tests**

Run: `npx jest src/i18n` → Expected: all pass. If `gezien 3×, laatste 11 sep` fails on the month token, confirm `nl.json` has the id `sep` with value `sep` and `en.json` maps it to `Sep`; the token pass in `tr` handles it.

- [ ] **Step 6: Commit**

```powershell
git add src/i18n
git commit -m "Stage 0: i18n runtime with t(), tr() and composers"
```

---

### Task 4: Money, dates, clock, logger, theme hook

**Files:**
- Create: `src/lib/money.ts`, `src/lib/dates.ts`, `src/lib/clock.ts`, `src/lib/log.ts`, `src/lib/theme.ts`, `src/lib/__tests__/money.test.ts`, `src/lib/__tests__/dates.test.ts`, `src/lib/__tests__/clock.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // money.ts
  export function formatCents(cents: number, opts?: { sign?: 'none' | 'plus' | 'auto'; whole?: boolean }): string;
  export function splitCents(cents: number): { euros: string; cents: string }; // '412' and '30' for the hero
  // dates.ts
  export function formatDay(iso: string, lang: Lang): string;         // '12 sep' → tr → '12 Sep'
  export function relativeDay(iso: string, now: Date, lang: Lang): string; // 'vandaag' | 'gisteren' | formatDay
  export function addDays(iso: string, n: number): string;
  export function toIso(d: Date): string;
  // clock.ts
  export type Clock = () => Date;
  export const DEMO_NOW: Date; // 2026-09-13T12:00:00+02:00
  export function useClock(): Date; // DEMO_NOW when session.demo, else new Date()
  // theme.ts
  export function useTheme(): { name: ThemeName; color: typeof color.light; category: typeof category.light; space; radius; size; text; shadow; font };
  export function categoryColor(key: string, theme?: ThemeName): string;
  export function statusColor(status: 'fine' | 'tight' | 'over', theme?: ThemeName): { fg: string; bg: string };
  // log.ts
  export const log: { info(msg: string, data?: unknown): void; warn(...): void; error(...): void; lines(): string[] };
  ```

- [ ] **Step 1: Write the failing tests**

`src/lib/__tests__/money.test.ts`:
```ts
import { formatCents, splitCents } from '../money';
test('Dutch format with euro sign and thin space', () => {
  expect(formatCents(123456)).toBe('€ 1.234,56');
  expect(formatCents(41230)).toBe('€ 412,30');
  expect(formatCents(-420, { sign: 'auto' })).toBe('− € 4,20');
  expect(formatCents(245000, { sign: 'plus' })).toBe('+ € 2.450,00');
  expect(formatCents(41230, { whole: true })).toBe('€ 412');
  expect(formatCents(2300, { whole: true })).toBe('€ 23');
});
test('hero split', () => { expect(splitCents(41230)).toEqual({ euros: '€ 412,', cents: '30' }); });
```

`src/lib/__tests__/dates.test.ts`:
```ts
import { formatDay, relativeDay, addDays } from '../dates';
test('day formatting per language', () => {
  expect(formatDay('2026-09-12', 'nl')).toBe('12 sep');
  expect(formatDay('2026-09-12', 'en')).toBe('12 Sep');
  expect(formatDay('2026-03-01', 'nl')).toBe('1 mrt');
});
test('relative days', () => {
  const now = new Date('2026-09-13T12:00:00+02:00');
  expect(relativeDay('2026-09-13', now, 'nl')).toBe('vandaag');
  expect(relativeDay('2026-09-12', now, 'en')).toBe('yesterday');
  expect(relativeDay('2026-09-10', now, 'nl')).toBe('10 sep');
});
test('addDays crosses months', () => { expect(addDays('2026-08-24', 30)).toBe('2026-09-23'); });
```

`src/lib/__tests__/clock.test.ts`:
```ts
import { DEMO_NOW } from '../clock';
test('demo clock is 13 Sep 2026', () => { expect(DEMO_NOW.toISOString().slice(0, 10)).toBe('2026-09-13'); });
```

- [ ] **Step 2: Run them**

Run: `npx jest src/lib` → Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

`src/lib/money.ts`:
```ts
const NBSP = '\u00A0';
function group(n: number): string {
  const s = Math.trunc(n).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
export function formatCents(cents: number, opts: { sign?: 'none' | 'plus' | 'auto'; whole?: boolean } = {}): string {
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100);
  const rest = abs % 100;
  const body = opts.whole ? `€${NBSP}${group(Math.round(abs / 100))}` : `€${NBSP}${group(euros)},${rest.toString().padStart(2, '0')}`;
  const sign = opts.sign ?? 'none';
  if (cents < 0 && sign !== 'none') return `−${NBSP}${body}`;
  if (cents > 0 && sign === 'plus') return `+${NBSP}${body}`;
  return body;
}
export function splitCents(cents: number): { euros: string; cents: string } {
  const [euros, c] = formatCents(cents).split(',');
  return { euros: `${euros},`, cents: c };
}
```
(The prototype renders `€ 1.234,56` with a normal space; the reference PNGs were rendered from that. If the visual diff on amounts exceeds the threshold, switch `NBSP` to `' '`. Decide once in D1 Task 1 and keep it.)

`src/lib/dates.ts`:
```ts
import { tr } from '@/i18n';
import type { Lang } from '@/state/session';
const NL_MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
export function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return toIso(new Date(y, m - 1, d + n));
}
export function formatDay(iso: string, lang: Lang): string {
  const [, m, d] = iso.split('-').map(Number);
  return tr(`${d} ${NL_MONTHS[m - 1]}`, lang);
}
export function relativeDay(iso: string, now: Date, lang: Lang): string {
  const today = toIso(now);
  if (iso === today) return tr('vandaag', lang);
  if (iso === addDays(today, -1)) return tr('gisteren', lang);
  return formatDay(iso, lang);
}
```

`src/lib/clock.ts`:
```ts
import { useSession } from '@/state/session';
export type Clock = () => Date;
export const DEMO_NOW = new Date('2026-09-13T12:00:00+02:00');
export const systemClock: Clock = () => new Date();
export const demoClock: Clock = () => new Date(DEMO_NOW);
export function getClock(): Clock { return useSession.getState().demo ? demoClock : systemClock; }
export function useClock(): Date { const demo = useSession((s) => s.demo); return demo ? demoClock() : systemClock(); }
```

`src/lib/log.ts`:
```ts
type Level = 'info' | 'warn' | 'error';
const buffer: string[] = [];
const MAX = 2000;
function write(level: Level, msg: string, data?: unknown) {
  const line = `${new Date().toISOString()} ${level.toUpperCase()} ${msg}${data === undefined ? '' : ' ' + JSON.stringify(data)}`;
  buffer.push(line); if (buffer.length > MAX) buffer.shift();
  if (level === 'error') console.error(line); else if (level === 'warn') console.warn(line);
}
export const log = {
  info: (m: string, d?: unknown) => write('info', m, d),
  warn: (m: string, d?: unknown) => write('warn', m, d),
  error: (m: string, d?: unknown) => write('error', m, d),
  lines: () => [...buffer],
};
// ponytail: in-memory ring buffer; Phase 1 adds the rolling file in documentDirectory/logs/ (phone spec §4.1).
```

`src/lib/theme.ts`:
```ts
import { color, category, space, radius, size, text, shadow, font, type ThemeName } from '@theme';
import { useSession } from '@/state/session';
export function useTheme() {
  const name = useSession((s) => s.theme);
  return { name, color: color[name], category: category[name], space, radius, size, text, shadow, font };
}
export function categoryColor(key: string, theme: ThemeName = useSession.getState().theme): string {
  const c = category[theme] as Record<string, string>;
  return c[key] ?? c.overig;
}
export function statusColor(status: 'fine' | 'tight' | 'over', theme: ThemeName = useSession.getState().theme) {
  const c = color[theme] as Record<string, string>;
  return { fg: c[status], bg: c[`${status}-bg`] };
}
```

- [ ] **Step 4: Run tests**

Run: `npx jest src/lib` → Expected: all pass.

- [ ] **Step 5: Commit**

```powershell
git add src/lib
git commit -m "Stage 0: money, dates, clock, logger and theme helpers"
```

---

### Task 5: Fonts, direction and theme in the root layout

**Files:**
- Modify: `app/_layout.tsx`
- Create: `src/components/AppProviders.tsx`

**Interfaces:**
- Produces: `AppProviders` wrapping QueryClientProvider, font loading, `dir` on web, `I18nManager` on native, background colour from tokens.

- [ ] **Step 1: Implement `AppProviders`**

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts, IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold } from '@expo-google-fonts/ibm-plex-sans';
import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold } from '@expo-google-fonts/ibm-plex-sans-arabic';
import { I18nManager, Platform, View } from 'react-native';
import { useEffect, type PropsWithChildren } from 'react';
import { useSession } from '@/state/session';
import { dirOf } from '@/i18n';
import { useTheme } from '@/lib/theme';

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: 0 } } });

export function AppProviders({ children }: PropsWithChildren) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const [loaded] = useFonts({ IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold });
  const dir = dirOf(lang);
  useEffect(() => {
    if (Platform.OS === 'web') { document.documentElement.dir = dir; document.documentElement.lang = lang; }
    else if (I18nManager.isRTL !== (dir === 'rtl')) { I18nManager.allowRTL(dir === 'rtl'); I18nManager.forceRTL(dir === 'rtl'); }
    // Native needs a reload for the flip to apply; Settings → Language triggers it (D3). Demo/visual runs are web-only.
  }, [dir, lang]);
  if (!loaded) return null;
  return (
    <QueryClientProvider client={client}>
      <View style={{ flex: 1, backgroundColor: color.paper, direction: dir }}>{children}</View>
    </QueryClientProvider>
  );
}
```

- [ ] **Step 2: Use it in `app/_layout.tsx`**

```tsx
import { Stack, useGlobalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { sessionFromParams, useSession } from '@/state/session';
import { AppProviders } from '@/components/AppProviders';

export default function RootLayout() {
  const params = useGlobalSearchParams();
  const set = useSession((s) => s.set);
  useEffect(() => { set(sessionFromParams(params as Record<string, string | string[] | undefined>)); }, [params, set]);
  return (
    <AppProviders>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />
    </AppProviders>
  );
}
```

- [ ] **Step 3: Verify on web**

Run `npm run web`; open `http://localhost:8081/?lang=ar` → Expected: `document.documentElement.dir === 'rtl'` in the console; page background is the token `paper` colour; fonts load (Network tab shows IBM Plex woff2).

- [ ] **Step 4: Commit**

```powershell
git add app/_layout.tsx src/components/AppProviders.tsx
git commit -m "Stage 0: fonts, direction and theme providers"
```

---

### Task 6: Drizzle schema, migration and database opener

**Files:**
- Create: `drizzle.config.ts`, `src/data/schema.ts`, `src/data/db.ts`, `src/data/migrations/` (generated), `src/data/__tests__/schema.test.ts`

**Interfaces:**
- Consumes: `kompas-phone-spec.md` §6 (SQL reference for all 24 tables).
- Produces:
  ```ts
  export const schema: { accounts, categories, transactions, merchantRules, receipts, receiptItems, itemKindCache, incomeSources, commitments, provisions, budgets, goals, cycles, bankSessions, syncRuns, alerts, wishlist, liabilities, contracts, referenceBudgets, calendarEvents, healthScores, cashLog, settings };
  export type Db = ExpoSQLiteDatabase<typeof schema>;
  export function getDb(): Db;                 // kompas.db, or kompas-demo.db when session.demo
  export function openDb(name: 'kompas.db' | 'kompas-demo.db'): Db;
  export function useDbReady(): { ready: boolean; error?: Error }; // runs migrations once per db
  ```

- [ ] **Step 1: Write the failing test**

`src/data/__tests__/schema.test.ts` (runs in Node, no SQLite: it checks the schema shape):
```ts
import { getTableColumns, getTableName } from 'drizzle-orm';
import * as schema from '../schema';

const EXPECTED = ['accounts','categories','transactions','merchant_rules','receipts','receipt_items','item_kind_cache','income_sources','commitments','provisions','budgets','goals','cycles','bank_sessions','sync_runs','alerts','wishlist','liabilities','contracts','reference_budgets','calendar_events','health_scores','cash_log','settings'];

test('every §6 table exists with the reference name', () => {
  const names = Object.values(schema).filter((t: any) => t && typeof t === 'object' && Symbol.for('drizzle:Name') in t).map((t: any) => getTableName(t));
  for (const n of EXPECTED) expect(names).toContain(n);
});
test('money columns are integers named *_cents', () => {
  const cols = getTableColumns(schema.transactions);
  expect(cols.amountCents.columnType).toBe('SQLiteInteger');
  expect(cols.dedupeHash.isUnique).toBe(true);
});
```

- [ ] **Step 2: Run it**

Run: `npx jest src/data` → Expected: FAIL, module not found.

- [ ] **Step 3: Write `src/data/schema.ts`**

Transcribe every table of phone spec §6 with this mapping: `TEXT` → `text()`, `INT`/`INTEGER` → `integer()`, `REAL` → `real()`, `id PK` → `integer('id').primaryKey({ autoIncrement: true })`, `UNIQUE` → `.unique()`, `NULL` → optional, `DEFAULT x` → `.default(x)`, `NOT NULL` where the spec gives no NULL → `.notNull()`. Column names stay snake_case in SQL and camelCase in TypeScript. The first six tables, exactly:

```ts
import { sqliteTable, text, integer, real, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const accounts = sqliteTable('accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  provider: text('provider').notNull(),
  externalId: text('external_id'),
  iban: text('iban').unique(),
  name: text('name').notNull(),
  currency: text('currency').notNull().default('EUR'),
  role: text('role', { enum: ['current', 'savings'] }).notNull().default('current'),
  inBudget: integer('in_budget').notNull().default(1),
  createdAt: text('created_at').notNull(),
});

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  key: text('key').notNull().unique(),               // token key: 'boodschappen', 'uiteten', … (theme/tokens.ts category)
  parentId: integer('parent_id'),
  kind: text('kind', { enum: ['income', 'fixed', 'variable', 'savings', 'transfer', 'ignore'] }).notNull(),
});

export const transactions = sqliteTable('transactions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  accountId: integer('account_id').notNull().references(() => accounts.id),
  bookingDate: text('booking_date').notNull(),
  valueDate: text('value_date'),
  amountCents: integer('amount_cents').notNull(),      // negative = debit
  currency: text('currency').notNull().default('EUR'),
  counterpartyName: text('counterparty_name'),
  counterpartyIban: text('counterparty_iban'),
  descriptionRaw: text('description_raw').notNull(),
  merchantKey: text('merchant_key').notNull(),
  displayName: text('display_name'),
  categoryId: integer('category_id').references(() => categories.id),
  categorySource: text('category_source', { enum: ['rule', 'llm', 'manual', 'commitment'] }),
  commitmentId: integer('commitment_id'),
  incomeSourceId: integer('income_source_id'),
  receiptId: integer('receipt_id'),
  source: text('source', { enum: ['camt', 'enablebanking', 'manual'] }).notNull(),
  externalRef: text('external_ref'),
  dedupeHash: text('dedupe_hash').notNull().unique(),
  needsReview: integer('needs_review').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

export const merchantRules = sqliteTable('merchant_rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  merchantKey: text('merchant_key').notNull().unique(),
  displayName: text('display_name').notNull(),
  categoryId: integer('category_id').notNull().references(() => categories.id),
  confidence: real('confidence').notNull(),
  source: text('source', { enum: ['seed', 'llm', 'manual'] }).notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const budgets = sqliteTable('budgets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  categoryId: integer('category_id').notNull().references(() => categories.id),
  limitCents: integer('limit_cents').notNull(),
  referenceCents: integer('reference_cents'),          // Nibud
  medianCents: integer('median_cents'),                // last 6 cycles, recomputed at cycle close
  createdAt: text('created_at').notNull(),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),                      // JSON
  updatedAt: text('updated_at').notNull(),
});
```

`displayName` on transactions, `key` on categories and `inBudget` on accounts are additions this design needs (the prototype shows display names, colour keys and the "Meetellen in budget" toggle); record them in `docs/DECISIONS.md`. Continue with `receipts`, `receiptItems`, `itemKindCache`, `incomeSources`, `commitments`, `provisions`, `goals`, `cycles`, `bankSessions`, `syncRuns`, `alerts`, `wishlist`, `liabilities`, `contracts`, `referenceBudgets`, `calendarEvents`, `healthScores`, `cashLog` from the §6 SQL with the same mapping. Export everything as named exports and also `export const schema = { accounts, categories, … }`.

- [ ] **Step 4: `drizzle.config.ts` and generate the first migration**

```ts
import { defineConfig } from 'drizzle-kit';
export default defineConfig({ dialect: 'sqlite', driver: 'expo', schema: './src/data/schema.ts', out: './src/data/migrations' });
```

Run: `npm run db:generate` → Expected: `src/data/migrations/0000_*.sql` and `migrations.js` created. Commit them.

- [ ] **Step 5: Write `src/data/db.ts`**

```ts
import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { openDatabaseSync } from 'expo-sqlite';
import migrations from './migrations/migrations';
import * as schema from './schema';
import { useSession } from '@/state/session';

export type Db = ExpoSQLiteDatabase<typeof schema>;
export type DbName = 'kompas.db' | 'kompas-demo.db';
const open = new Map<DbName, Db>();

export function openDb(name: DbName): Db {
  let db = open.get(name);
  if (!db) { db = drizzle(openDatabaseSync(name, { enableChangeListener: true }), { schema }); open.set(name, db); }
  return db;
}
export function dbNameFor(demo: boolean): DbName { return demo ? 'kompas-demo.db' : 'kompas.db'; }
export function getDb(): Db { return openDb(dbNameFor(useSession.getState().demo)); }
export function useDbReady() {
  const demo = useSession((s) => s.demo);
  const { success, error } = useMigrations(openDb(dbNameFor(demo)), migrations);
  return { ready: success, error: error ?? undefined };
}
```

- [ ] **Step 6: Run the schema test and typecheck**

Run: `npx jest src/data && npm run typecheck` → Expected: pass.

- [ ] **Step 7: Commit**

```powershell
git add drizzle.config.ts src/data
git commit -m "Stage 0: Drizzle schema for phone spec §6 and first migration"
```

---

### Task 7: Demo fixture, state overlays and seeding

**Files:**
- Create: `src/data/demo/fixture.ts`, `src/data/demo/states.ts`, `src/data/demo/seed.ts`, `src/data/demo/__tests__/fixture.test.ts`
- Modify: `app/_layout.tsx` (seed when demo)

**Interfaces:**
- Consumes: `schema`, `DEMO_NOW`.
- Produces:
  ```ts
  export type Fixture = { [K in keyof typeof schema]?: InferInsertModel<(typeof schema)[K]>[] };
  export const fixture: Fixture;                               // base dataset
  export type DemoState = 'setup' | 'payday' | 'negative' | 'nopayday' | 'empty' | 'processing' | 'failed';
  export const states: Record<DemoState, (f: Fixture) => Fixture>; // pure overlays
  export async function seedDemo(db: Db, state: DemoState | null): Promise<void>;
  export function demoNow(state: DemoState | null): Date;   // DEMO_NOW, or 2026-09-24 for 'payday'
  ```

Fixture values come from the prototype, which is what the reference PNGs show: `prototype/parts/7-js.html` (`BUDGETS`, `TX`, `CANDIDATES`, `RECEIPT`, `LEAKS`, `HEALTH`) and the screen markup (balances, fixed costs, provisions, goals, liabilities, contracts, wishlist, mail, inbox rows). UI spec §11.2 is the narrative; where it differs from the prototype (e.g. Today shows balance € 2.052,55 across two accounts), the prototype wins.

- [ ] **Step 1: Write the failing test (fixture arithmetic must reproduce the hero)**

`src/data/demo/__tests__/fixture.test.ts`:
```ts
import { fixture, states } from '../fixture';
import { states as overlays } from '../states';

const sum = (xs: { amountCents: number }[]) => xs.reduce((a, x) => a + x.amountCents, 0);

test('accounts: ABN current, ABN savings (Buffer), bunq', () => {
  expect(fixture.accounts!.map((a) => a.name)).toEqual(['ABN AMRO betaalrekening', 'ABN AMRO spaarrekening', 'bunq']);
});
test('budgets match the prototype BUDGETS table', () => {
  const byKey = Object.fromEntries(fixture.budgets!.map((b) => [b.categoryId, b.limitCents]));
  expect(Object.values(byKey).sort((a, b) => a - b)).toEqual([4000, 6000, 8000, 9000, 12000, 15000, 48000]);
});
test('fixed costs due this cycle total € 1.830 with € 680 paid', () => {
  const due = fixture.commitments!.filter((c) => c.active).reduce((a, c) => a + c.amountCents, 0); // the fixture stores each commitment's amount due this cycle (14 rows, € 1.830); Phase 3 introduces cadence spreading
  expect(due).toBe(183000);
});
test('setup overlay empties transactions and unsets payday', () => {
  const f = overlays.setup(fixture);
  expect(f.transactions).toEqual([]);
  expect(f.settings!.find((s) => s.key === 'payday')).toBeUndefined();
});
```

(Adjust the exact fixed-cost list when transcribing §11.2: Huur 1150, Energie 145, Zorgverzekering 142, Odido 27, Ziggo 52, Sportschool 29, Netflix 12, Spotify 11, Gemeente 95 quarterly, Autoverzekering 68 → monthly-due sum 1.830 as the spec states; document any rounding in a comment.)

- [ ] **Step 2: Run it**

Run: `npx jest src/data/demo` → Expected: FAIL.

- [ ] **Step 3: Write `src/data/demo/fixture.ts`**

Structure (fill every table the D1–D3 screens read; the first rows are given, continue in the same style from the prototype constants):

```ts
import type { InferInsertModel } from 'drizzle-orm';
import * as schema from '../schema';

export type Fixture = { [K in keyof typeof schema]?: InferInsertModel<(typeof schema)[K]>[] };
const T = '2026-09-13T12:00:00.000Z';

export const fixture: Fixture = {
  categories: [
    { id: 1, key: 'boodschappen', name: 'Boodschappen', kind: 'variable' },
    { id: 2, key: 'uiteten', name: 'Uit eten', kind: 'variable' },
    { id: 3, key: 'bezorgd', name: 'Bezorgd', kind: 'variable' },
    { id: 4, key: 'koffie', name: 'Koffie & snacks', kind: 'variable' },
    { id: 5, key: 'vervoer', name: 'Vervoer', kind: 'variable' },
    { id: 6, key: 'kleding', name: 'Kleding', kind: 'variable' },
    { id: 7, key: 'overig', name: 'Overig', kind: 'variable' },
    { id: 8, key: 'inkomen', name: 'Inkomen', kind: 'income' },
    { id: 9, key: 'openstaand', name: 'Openstaand', kind: 'fixed' },
    { id: 10, key: 'abonnementen', name: 'Abonnementen', kind: 'fixed' },
    { id: 11, key: 'wonen', name: 'Wonen', kind: 'fixed' },
    { id: 12, key: 'verzekeringen', name: 'Verzekeringen', kind: 'fixed' },
    { id: 13, key: 'sparen', name: 'Sparen', kind: 'savings' },
  ],
  accounts: [
    { id: 1, provider: 'abnamro', iban: 'NL00ABNA0000001234', name: 'ABN AMRO betaalrekening', role: 'current', inBudget: 1, createdAt: T },
    { id: 2, provider: 'abnamro', iban: 'NL00ABNA0000005678', name: 'ABN AMRO spaarrekening', role: 'savings', inBudget: 0, createdAt: T },
    { id: 3, provider: 'bunq', iban: 'NL00BUNQ0000009012', name: 'bunq', role: 'current', inBudget: 1, createdAt: T },
  ],
  budgets: [
    { id: 1, categoryId: 1, limitCents: 48000, referenceCents: 42000, medianCents: 54000, createdAt: T },
    { id: 2, categoryId: 2, limitCents: 9000, referenceCents: 6000, medianCents: 11000, createdAt: T },
    { id: 3, categoryId: 3, limitCents: 6000, referenceCents: null, medianCents: 5800, createdAt: T },
    { id: 4, categoryId: 4, limitCents: 4000, referenceCents: null, medianCents: 3800, createdAt: T },
    { id: 5, categoryId: 5, limitCents: 12000, referenceCents: 11000, medianCents: 9500, createdAt: T },
    { id: 6, categoryId: 6, limitCents: 15000, referenceCents: 7000, medianCents: 12000, createdAt: T },
    { id: 7, categoryId: 7, limitCents: 8000, referenceCents: null, medianCents: 4000, createdAt: T },
  ],
  settings: [
    { key: 'payday', value: '24', updatedAt: T },
    { key: 'lastSyncAt', value: '"2026-09-13T12:02:00.000Z"', updatedAt: T },
  ],
  transactions: [
    // prototype TX groups, newest first; amounts negative for debits; merchantKey = lowercase display name
    { id: 1, accountId: 1, bookingDate: '2026-09-12', amountCents: -6742, descriptionRaw: 'BEA, Betaalpas · ALBERT HEIJN 1633 VEGHEL,PAS123 · NR:8H2K3L 12.09.26/14:31', merchantKey: 'albert heijn', displayName: 'Albert Heijn', categoryId: 1, categorySource: 'rule', receiptId: 2, source: 'camt', dedupeHash: 'demo-ah-67-42', needsReview: 0, createdAt: T },
    { id: 2, accountId: 1, bookingDate: '2026-09-12', amountCents: -3418, descriptionRaw: 'BEA, Betaalpas · LIDL 512 VEGHEL', merchantKey: 'lidl', displayName: 'Lidl', categoryId: 1, categorySource: 'rule', receiptId: 1, source: 'camt', dedupeHash: 'demo-lidl-34-18', needsReview: 0, createdAt: T },
    { id: 3, accountId: 1, bookingDate: '2026-09-12', amountCents: -420, descriptionRaw: 'BEA, Betaalpas · COFFEE COMPANY', merchantKey: 'coffee company', displayName: 'Coffee Company', categoryId: null, source: 'camt', dedupeHash: 'demo-cc-12', needsReview: 1, createdAt: T },
    // … continue with every row of TX in prototype/parts/7-js.html (11 sep: Thuisbezorgd −30,95 cat 3 mail; Disney+ −8,99 review; 10 sep: Ziggo −52 commitmentId 5; Coffee Company −4,20 review; 9 sep: Spotify −11 commitmentId 8; NS −23,90 cat 5; 8 sep: Jumbo −23,90 cat 1 receiptId 3; 6 sep: Netflix −12 commitmentId 7; 5 sep: Klarna −103 cat 9; 3 sep: Autoverzekering −68 commitmentId 10; Bakkerij Van Dijk −4,20 review; 24 aug: Werkgever B.V. +2450 incomeSourceId 1; Huur −1150 commitmentId 1)
  ],
  // commitments (10), incomeSources (1), provisions (3), goals (1), liabilities (Klarna 41200 with two purchases), contracts (2),
  // wishlist (2), receipts (3) + receiptItems (Lidl 11 rows from RECEIPT), alerts (3 unread), cycles (current + 6 closed with
  // healthScores from HEALTH), referenceBudgets (Nibud), calendarEvents — transcribe from the prototype screens and §11.2.
};
```

The bol.com pending purchase (€ 103, 3 × € 34,33) belongs to the `purchases` table of §25.5, which is not in the first migration; in this stage it is a `transactions` row with `source: 'manual'`, `dedupeHash: 'demo-bol-103'` and `needsReview: 0`, and Phase 6c moves it. Note this in `docs/DECISIONS.md`.

- [ ] **Step 4: Write `src/data/demo/states.ts`**

```ts
import type { Fixture } from './fixture';
export type DemoState = 'setup' | 'payday' | 'negative' | 'nopayday' | 'empty' | 'processing' | 'failed';

const without = (f: Fixture, key: string): Fixture => ({ ...f, settings: (f.settings ?? []).filter((s) => s.key !== key) });

export const states: Record<DemoState, (f: Fixture) => Fixture> = {
  setup: (f) => ({ ...without(f, 'payday'), transactions: [], receipts: [], receiptItems: [], commitments: [], alerts: [], budgets: [], settings: [] }),
  payday: (f) => ({ ...f, settings: [...(f.settings ?? []).filter((s) => s.key !== 'lastSyncAt'), { key: 'lastSyncAt', value: '"2026-09-24T08:02:00.000Z"', updatedAt: '2026-09-24T08:02:00.000Z' }] }),
  negative: (f) => ({
    ...f,
    transactions: [...(f.transactions ?? []), { id: 900, accountId: 1, bookingDate: '2026-09-11', amountCents: -215000, descriptionRaw: 'SEPA Overboeking · Garage De Wit', merchantKey: 'garage de wit', displayName: 'Garage De Wit', categoryId: 7, categorySource: 'manual', source: 'camt', dedupeHash: 'demo-garage', needsReview: 0, createdAt: '2026-09-11T10:00:00.000Z' }],
    settings: [...(f.settings ?? []).filter((s) => s.key !== 'lastSyncAt'), { key: 'lastSyncAt', value: '"2026-09-10T14:00:00.000Z"', updatedAt: '2026-09-10T14:00:00.000Z' }],
  }),
  nopayday: (f) => without(f, 'payday'),
  empty: (f) => ({ ...f, transactions: [], alerts: [], commitments: [], budgets: [], goals: [], provisions: [], wishlist: [], liabilities: [], contracts: [] }),
  processing: (f) => f,
  failed: (f) => f,
};

export function demoNow(state: DemoState | null): Date {
  return new Date(state === 'payday' ? '2026-09-27T09:00:00+02:00' : '2026-09-13T12:00:00+02:00'); // 27 Sep 2026 is a Sunday: payday + weekly review
}
```

The exact rows for `negative` must reproduce `Screen/Today-Negative` (`prototype/parts/4b-extra-screens.html` lines 28–57): read the hero figure there and size the extra debit so the engine yields it. `processing` and `failed` change no data; the Scan screens read `session.state` directly (D1).

- [ ] **Step 5: Write `src/data/demo/seed.ts`**

```ts
import { sql } from 'drizzle-orm';
import * as schema from '../schema';
import type { Db } from '../db';
import { fixture, type Fixture } from './fixture';
import { states, type DemoState } from './states';

export async function seedDemo(db: Db, state: DemoState | null): Promise<void> {
  const data: Fixture = state ? states[state](fixture) : fixture;
  await db.transaction(async (tx) => {
    for (const name of Object.keys(schema) as (keyof typeof schema)[]) {
      const table = schema[name] as any;
      if (!table || typeof table !== 'object') continue;
      await tx.run(sql`DELETE FROM ${table}`);
      const rows = data[name];
      if (rows && rows.length) await tx.insert(table).values(rows as any[]);
    }
  });
}
```

- [ ] **Step 6: Seed from the root layout when demo is on**

In `app/_layout.tsx`, inside `AppProviders`, add a `DemoGate`:
```tsx
function DemoGate({ children }: PropsWithChildren) {
  const { demo, state } = useSession();
  const { ready, error } = useDbReady();
  const [seeded, setSeeded] = useState(!demo);
  useEffect(() => {
    if (!demo || !ready) return;
    seedDemo(getDb(), state as DemoState | null).then(() => setSeeded(true)).catch((e) => log.error('seedDemo', String(e)));
  }, [demo, ready, state]);
  if (error) return <Text testID="db-error">{String(error.message)}</Text>;
  if (!ready || !seeded) return null;
  return <>{children}</>;
}
```
and make `demoClock` in `src/lib/clock.ts` read `demoNow(useSession.getState().state as DemoState | null)` instead of the constant.

- [ ] **Step 7: Web SQLite spike (time-boxed to half a day)**

Run `npm run web`, open `http://localhost:8081/?demo=1`. Expected: no `db-error`, and in DevTools `SharedArrayBuffer` is defined. If expo-sqlite's wasm fails to load or migrations throw on web after following the Expo "Web setup" section for `expo-sqlite`, stop and implement the fallback from the design spec §3: `src/data/demo/memoryRepos.ts` — read-only repository functions over the fixture arrays, selected in `src/data/repos/index.ts` when `Platform.OS === 'web' && session.demo`. Record which path was taken in `docs/DECISIONS.md`.

- [ ] **Step 8: Run tests and commit**

Run: `npx jest src/data && npm run typecheck` → Expected: pass.

```powershell
git add src/data app/_layout.tsx src/lib/clock.ts docs/DECISIONS.md
git commit -m "Stage 0: demo fixture, state overlays and seeding"
```

---

### Task 8: Core engine — cycle and safe-to-spend (demo assertion)

**Files:**
- Create: `src/engine/cycle.ts`, `src/engine/budget.ts`, `src/engine/__tests__/cycle.test.ts`, `src/engine/__tests__/budget.test.ts`, `src/engine/__tests__/demo.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // cycle.ts
  export interface Cycle { start: string; end: string; days: number; elapsed: number; left: number; nextPayday: string }
  export function cycleFor(payday: number, now: Date): Cycle;   // payday-to-payday, end = day before next payday
  // budget.ts
  export interface BudgetInput { incomeCents: number; fixedDueCents: number; provisionsCents: number; savingsCents: number; variableSpentCents: number; cycle: Cycle }
  export interface SafeToSpend { safeCents: number; perDayCents: number; perDayEuros: number }
  export function safeToSpend(i: BudgetInput): SafeToSpend;
  export type PaceStatus = 'fine' | 'tight' | 'over';
  export function paceStatus(spentCents: number, limitCents: number, cycle: Cycle): PaceStatus; // prototype statusOf: over if spent>limit; tight if spent/limit > elapsed/days + 0.05
  export function elapsedFraction(cycle: Cycle): number;
  ```

- [ ] **Step 1: Write the failing tests**

`src/engine/__tests__/cycle.test.ts`:
```ts
import { cycleFor } from '../cycle';
test('13 Sep with payday 24 → 24 Aug–23 Sep, 31 days, 21 elapsed, 11 left', () => {
  const c = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));
  expect(c).toEqual({ start: '2026-08-24', end: '2026-09-23', days: 31, elapsed: 21, left: 11, nextPayday: '2026-09-24' });
});
test('on payday the new cycle starts', () => {
  const c = cycleFor(24, new Date('2026-09-24T09:00:00+02:00'));
  expect(c.start).toBe('2026-09-24'); expect(c.elapsed).toBe(1);
});
test('payday 31 in a 30-day month clamps', () => {
  const c = cycleFor(31, new Date('2026-05-05T12:00:00+02:00'));
  expect(c.start).toBe('2026-04-30');
});
```

`src/engine/__tests__/budget.test.ts`:
```ts
import { cycleFor } from '../cycle';
import { safeToSpend, paceStatus } from '../budget';
const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));
test('demo: 3300 − 1830 − 165 − 250 − 642,70 = 412,30 → € 37,48/day → € 37 shown (ruling A, docs/DECISIONS.md 2026-09-18)', () => {
  const r = safeToSpend({ incomeCents: 330000, fixedDueCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableSpentCents: 64270, cycle });
  expect(r.safeCents).toBe(41230);
  expect(r.perDayCents).toBe(3748);
});
test('pace status follows the prototype rule', () => {
  expect(paceStatus(31200, 48000, cycle)).toBe('fine');   // 0.65 vs 0.677+0.05
  expect(paceStatus(9600, 9000, cycle)).toBe('over');
  expect(paceStatus(9600, 12000, cycle)).toBe('tight');   // 0.80 > 0.727
});
```

`src/engine/__tests__/demo.test.ts`:
```ts
import { fixture } from '@/data/demo/fixture';
import { cycleFor } from '../cycle';
import { safeToSpend } from '../budget';
test('the demo fixture reproduces the hero € 412,30', () => {
  const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));
  const income = fixture.transactions!.filter((t) => t.incomeSourceId).reduce((a, t) => a + t.amountCents, 0);
  const fixedDue = fixture.commitments!.reduce((a, c) => a + c.amountCents, 0);
  const provisions = fixture.provisions!.reduce((a, p) => a + p.monthlySetAsideCents, 0);
  const savings = fixture.goals!.filter((g) => g.isBuffer).reduce((a, g) => a + g.monthlyContributionCents, 0);
  const variable = -fixture.transactions!.filter((t) => t.categoryId && t.categoryId <= 7 && t.amountCents < 0).reduce((a, t) => a + t.amountCents, 0);
  expect(safeToSpend({ incomeCents: income, fixedDueCents: fixedDue, provisionsCents: provisions, savingsCents: savings, variableSpentCents: variable, cycle }).safeCents).toBe(41230);
});
```

If the transcribed transactions do not sum to € 642,70 of variable spend, add an `overig` row dated 2026-09-01 that closes the gap (the prototype list is "latest transactions", not the whole cycle) and note it in the fixture.

- [ ] **Step 2: Run them**

Run: `npx jest src/engine` → Expected: FAIL.

- [ ] **Step 3: Implement**

`src/engine/cycle.ts`:
```ts
import { addDays, toIso } from '@/lib/dates';
export interface Cycle { start: string; end: string; days: number; elapsed: number; left: number; nextPayday: string }

function clampedDate(y: number, m0: number, day: number): Date {
  const last = new Date(y, m0 + 1, 0).getDate();
  return new Date(y, m0, Math.min(day, last));
}
export function cycleFor(payday: number, now: Date): Cycle {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let start = clampedDate(today.getFullYear(), today.getMonth(), payday);
  if (start > today) start = clampedDate(today.getFullYear(), today.getMonth() - 1, payday);
  const next = clampedDate(start.getFullYear(), start.getMonth() + 1, payday);
  const days = Math.round((next.getTime() - start.getTime()) / 86_400_000);
  const elapsed = Math.round((today.getTime() - start.getTime()) / 86_400_000) + 1;
  return { start: toIso(start), end: addDays(toIso(next), -1), days, elapsed, left: days - elapsed, nextPayday: toIso(next) };
}
```
(`src/lib/dates.ts` must not import from `src/engine`; it only imports `@/i18n`. Keep the engine free of React and data imports.)

`src/engine/budget.ts`:
```ts
import type { Cycle } from './cycle';
export interface BudgetInput { incomeCents: number; fixedDueCents: number; provisionsCents: number; savingsCents: number; variableSpentCents: number; cycle: Cycle }
export interface SafeToSpend { safeCents: number; perDayCents: number; perDayEuros: number }
export type PaceStatus = 'fine' | 'tight' | 'over';

export function safeToSpend(i: BudgetInput): SafeToSpend {
  const safeCents = i.incomeCents - i.fixedDueCents - i.provisionsCents - i.savingsCents - i.variableSpentCents;
  const perDayCents = i.cycle.left > 0 ? Math.round(safeCents / i.cycle.left) : safeCents;
  return { safeCents, perDayCents, perDayEuros: Math.floor(perDayCents / 100) };
}
export function elapsedFraction(c: Cycle): number { return c.elapsed / c.days; }
export function paceStatus(spentCents: number, limitCents: number, c: Cycle): PaceStatus {
  if (spentCents > limitCents) return 'over';
  return spentCents / limitCents > elapsedFraction(c) + 0.05 ? 'tight' : 'fine';
}
```

- [ ] **Step 4: Run tests**

Run: `npx jest src/engine` → Expected: pass. `perDayEuros` for 3748 is 37, which is what the hero shows after Task 14 corrects the prototype's "€ 23 per dag" (`docs/DECISIONS.md` #15). Add to `budget.test.ts`: `expect(r.perDayEuros).toBe(37);`.

- [ ] **Step 5: Commit**

```powershell
git add src/engine
git commit -m "Stage 0: cycle and safe-to-spend engine with demo assertion"
```

---

### Task 9: String audit (decision 8)

**Files:**
- Create: `tools/design-sync/audit-strings.mjs`, `docs/superpowers/strings-audit.md`
- Modify (design-change path only): `prototype/parts/9-i18n.html` (`RULES`), `prototype/parts/8-ar.html` (Arabic rules), then regenerate `design/strings.json` and `i18n/`.

**Interfaces:**
- Produces: `docs/superpowers/strings-audit.md` listing every id that contains a digit, classified as `static` (a real label such as `stap-1-van-4` that still needs a pattern), `composed` (mapped to a pattern family + composer name), or `demo-literal` (only ever shown with demo data, e.g. `albert-heijn-14-artikelen`).

- [ ] **Step 1: Write the audit script**

```js
#!/usr/bin/env node
// Lists i18n ids that carry numbers, and whether a pattern in i18n/patterns.json covers their Dutch text.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const nl = JSON.parse(fs.readFileSync(path.join(root, 'i18n/nl.json'), 'utf8'));
const patterns = JSON.parse(fs.readFileSync(path.join(root, 'i18n/patterns.json'), 'utf8')).map(p => { const m = /^\/(.*)\/([a-z]*)$/s.exec(p.source); return new RegExp(m[1], m[2]); });
const rows = Object.entries(nl).filter(([id]) => /\d/.test(id)).map(([id, text]) => {
  const generic = text.replace(/\d+([.,]\d+)?/g, 'N');
  const covered = patterns.some(re => { re.lastIndex = 0; return re.test(text); });
  return `| \`${id}\` | ${text} | ${generic} | ${covered ? 'pattern' : '**none**'} |`;
});
const out = ['# String audit', '', `${rows.length} ids contain digits.`, '', '| id | Dutch | family | coverage |', '|---|---|---|---|', ...rows].join('\n');
fs.writeFileSync(path.join(root, 'docs/superpowers/strings-audit.md'), out);
console.log(`${rows.length} ids written to docs/superpowers/strings-audit.md; ${rows.filter(r => r.includes('**none**')).length} without a pattern`);
```

- [ ] **Step 2: Run it and classify**

Run: `node tools/design-sync/audit-strings.mjs`. Open the file and add a fifth column `class` with `static` / `composed` / `demo-literal` for each row, and for `composed` rows the composer name to add to `src/i18n/compose.ts` (group by family: `N te bevestigen`, `N bonnen`, `N artikelen`, `gezien N×, laatste D`, `€ N per dag, nog N dagen tot salaris`, `N van N`, `dag N van N`, `bijgewerkt HH:MM`, `nog N dagen`, …).

- [ ] **Step 3: Add the missing patterns to the prototype (design-change path)**

For every `composed` family marked `**none**`, add a rule to `RULES` in `prototype/parts/9-i18n.html` (EN) and the Arabic equivalent in `prototype/parts/8-ar.html`, in the same regex + replacement form as the existing rules. Then:

```powershell
python prototype/build.py
node tools/design-sync/extract.mjs; node tools/design-sync/gen-theme.mjs; node tools/design-sync/gen-strings.mjs
node tools/design-sync/check-drift.mjs
node tools/design-sync/audit-strings.mjs
```
Expected: `no drift`; the audit reports 0 `composed` rows without a pattern. Reference screenshots do not change (the rules only affect translation of text the prototype already renders identically).

- [ ] **Step 4: Add the composers**

For each family add one function to `src/i18n/compose.ts` and one test line in `src/i18n/__tests__/i18n.test.ts` asserting the EN result for a demo value. Run `npx jest src/i18n` → pass.

- [ ] **Step 5: Commit**

```powershell
git add tools/design-sync/audit-strings.mjs docs/superpowers/strings-audit.md prototype design i18n theme src/i18n
git commit -m "Stage 0: string audit, missing patterns added through the prototype"
```

---

### Task 10: Generate the 61 route stubs

**Files:**
- Create: `tools/design-sync/gen-routes.mjs`, `src/components/ScreenStub.tsx`, 56 files under `app/` (routes with `?state=` share a file)
- Modify: `app/(tabs)/_layout.tsx`

**Interfaces:**
- Consumes: `tools/design-sync/tests/routes.json`.
- Produces: one expo-router file per distinct path; each renders `<ScreenStub id="<screen id>" />` until D1–D3 replace it. `ScreenStub` shows the id and the current `state`, no user-facing text.

- [ ] **Step 1: Write `ScreenStub`**

```tsx
import { View, Text } from 'react-native';
import { useSession } from '@/state/session';
import { useTheme } from '@/lib/theme';
export function ScreenStub({ id }: { id: string }) {
  const state = useSession((s) => s.state);
  const { color, text } = useTheme();
  return (
    <View testID={`screen-${id}`} style={{ flex: 1, padding: 20, backgroundColor: color.paper }}>
      <Text style={{ ...text.title, color: color.ink }}>{id}</Text>
      <Text style={{ ...text.meta, color: color['ink-2'] }}>{state ?? ''}</Text>
    </View>
  );
}
```

- [ ] **Step 2: Write the generator**

```js
#!/usr/bin/env node
// Creates a stub file under app/ for every distinct route path in routes.json. Never overwrites an existing file.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const routes = JSON.parse(fs.readFileSync(path.join(root, 'tools/design-sync/tests/routes.json'), 'utf8')).screens;
const TABS = new Set(['/', '/transactions', '/scan', '/plan', '/insights']);
const byPath = new Map();
for (const [id, { route }] of Object.entries(routes)) { const p = route.split('?')[0]; if (!byPath.has(p)) byPath.set(p, id); }
let created = 0;
for (const [p, id] of byPath) {
  const segs = p === '/' ? ['index'] : p.slice(1).split('/').map(s => s.startsWith('demo-') || /^(boodschappen|fruit|banaan|jumbo)$/.test(s) ? null : s);
  // dynamic segments: replace demo ids and sample slugs with [param] names from the design spec §4
  const file = fileFor(p);
  const abs = path.join(root, 'app', file);
  if (fs.existsSync(abs)) continue;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `import { ScreenStub } from '@/components/ScreenStub';\nexport default function Screen() { return <ScreenStub id="${id}" />; }\n`);
  created++;
}
function fileFor(p) {
  const map = {
    '/': '(tabs)/index.tsx', '/transactions': '(tabs)/transactions/index.tsx', '/scan': '(tabs)/scan/index.tsx', '/plan': '(tabs)/plan/index.tsx', '/insights': '(tabs)/insights/index.tsx',
    '/transactions/demo-ah-67-42': '(tabs)/transactions/[id].tsx', '/transactions/demo-huur-1150': '(tabs)/transactions/[id].tsx',
    '/receipts/demo-ah-10sep': 'receipts/[id].tsx', '/purchases/demo-bol-103': 'purchases/[id].tsx',
    '/scan/review/demo-lidl-34-18': '(tabs)/scan/review/[id].tsx',
    '/plan/fixed/demo-huur': '(tabs)/plan/fixed/[id].tsx',
    '/insights/category/boodschappen': '(tabs)/insights/category/[id].tsx',
    '/insights/groceries/fruit': '(tabs)/insights/groceries/[sub]/index.tsx', '/insights/groceries/fruit/banaan': '(tabs)/insights/groceries/[sub]/[product].tsx',
    '/settings/banks/demo-abnamro': 'settings/banks/[id].tsx', '/settings/receipts/login/jumbo': 'settings/receipts/login/[source].tsx',
  };
  if (map[p]) return map[p];
  const segs = p.slice(1).split('/');
  const top = segs[0];
  const under = ['transactions', 'scan', 'plan', 'insights'].includes(top) ? '(tabs)/' : '';
  return under + segs.join('/') + '.tsx';
}
console.log(`${created} stub files created`);
```

Rules baked in: tab roots and their sub-screens live under `app/(tabs)/`; `chat`, `inbox`, `review`, `receipts/*`, `purchases/*`, `settings/*` are root-level stack screens. Two `?state=` screens that share a path (`/transactions/demo-ah-67-42` and `/transactions/demo-huur-1150` both map to `[id].tsx`) get one file.

- [ ] **Step 3: Run it, then wire the tab layout**

Run: `node tools/design-sync/gen-routes.mjs` → Expected: `N stub files created` (about 50). `app/(tabs)/_layout.tsx` keeps the default `Tabs` with five screens declared: `index`, `transactions`, `scan`, `plan`, `insights`; nested folders under a tab need their own `_layout.tsx` with `<Stack screenOptions={{ headerShown: false }} />` (create `(tabs)/transactions/_layout.tsx`, `(tabs)/scan/_layout.tsx`, `(tabs)/plan/_layout.tsx`, `(tabs)/insights/_layout.tsx`).

- [ ] **Step 4: Verify every route renders**

Write `tools/design-sync/tests/routes-smoke.spec.ts`:
```ts
import { test, expect } from '@playwright/test';
import fs from 'node:fs'; import path from 'node:path';
const routes = JSON.parse(fs.readFileSync(path.join(__dirname, 'routes.json'), 'utf8')).screens as Record<string, { route: string }>;
for (const [id, { route }] of Object.entries(routes)) {
  test(`${id} route renders`, async ({ page }) => {
    await page.goto(`${route}${route.includes('?') ? '&' : '?'}demo=1&lang=en`);
    await expect(page.getByTestId(`screen-${id}`).or(page.getByTestId(/^screen-/))).toBeVisible();
  });
}
```
Run: `npm run web` (other terminal) then `npx playwright test -c tools/design-sync/playwright.config.ts routes-smoke` → Expected: 61 passed. (The `.or()` accepts the shared-file cases where the stub id is the first mapped id.)

- [ ] **Step 5: Drift check and commit**

Run: `npm run drift` → Expected: `no drift`, `routes.json complete: 0 of 61 screens done`.

```powershell
git add app tools/design-sync/gen-routes.mjs tools/design-sync/tests/routes-smoke.spec.ts src/components/ScreenStub.tsx
git commit -m "Stage 0: route stubs for all 61 prototype screens"
```

---

### Task 11: Visual test wiring and CI

**Files:**
- Modify: `.github/workflows/design-drift.yml` (enable the `visual` job), `tools/design-sync/README.md` (start command)

- [ ] **Step 1: Run the visual test locally against the stubs**

With `npm run web` running: `$env:KOMPAS_ALL='1'; npx playwright test -c tools/design-sync/playwright.config.ts visual` → Expected: it executes 183 tests (61 × 3) and every one fails on screenshot mismatch. That proves the harness sees the app. Without `KOMPAS_ALL` it skips all (0 done).

- [ ] **Step 2: Enable the CI job**

Uncomment the `visual` job in `.github/workflows/design-drift.yml`, set the start command to `npm run web &` and add `- run: npm test -- --ci` and `- run: npm run typecheck` steps to the `drift` job after `npm ci`. Add `- uses: actions/setup-python@v5` before the drift check only if `prototype/build.py` is run in CI (it is not; leave it out).

- [ ] **Step 3: Update the README start command**

In `tools/design-sync/README.md` under "Wire into the app", replace the placeholder start command with `npm run web` and add: "Demo mode seeds `kompas-demo.db` from `src/data/demo/`; `?state=` selects an overlay from `src/data/demo/states.ts`."

- [ ] **Step 4: Commit and push; confirm CI is green on the drift job**

```powershell
git add .github tools/design-sync/README.md
git commit -m "Stage 0: enable visual job in CI"
git push
```

---

### Task 12: Android dev build

**Files:**
- Modify: `.gitignore` (`android/`, `ios/`, `*.keystore`), `docs/DECISIONS.md`

- [ ] **Step 1: Prebuild and run on the connected phone**

```powershell
npx expo prebuild --platform android --clean
npx expo run:android --device
```
Expected: the app installs and opens on the Today stub. Enable USB debugging first; if no device, `--device` lists emulators.

- [ ] **Step 2: Release APK for sideloading**

```powershell
cd android; .\gradlew assembleRelease; cd ..
```
Expected: `android/app/build/outputs/apk/release/app-release.apk`. Signing uses the debug keystore for now; Phase 1 creates a real keystore outside the repo (phone spec §4.3). Note in `docs/DECISIONS.md`.

- [ ] **Step 3: Commit**

```powershell
git add .gitignore docs/DECISIONS.md
git commit -m "Stage 0: Android dev build and APK"
```

---

### Task 13: Record execution facts in `docs/DECISIONS.md`

**Files:**
- Modify: `docs/DECISIONS.md` (the owner's 19 answers are already there under 2026-09-17; do not ask them again)

- [ ] **Step 1: Read `docs/DECISIONS.md`** and confirm every default the code assumes matches it (payday 24, DeepSeek preset, Drive folder without images, Nibud single € 2.000–2.750, no seeds).

- [ ] **Step 2: Record**

The Expo SDK version installed, the web-SQLite spike outcome (Task 7 Step 7), the schema additions (Task 6), the "€ 23 per day" rule question (Task 8 Step 4), and the pending-purchase placement (Task 7 Step 3).

- [ ] **Step 3: Commit**

```powershell
git add docs/DECISIONS.md
git commit -m "Stage 0: owner decisions and open questions"
```

---

### Task 14: Prototype corrections decided by the owner (design-change path)

**Files:**
- Modify: `prototype/parts/1-head.html` (`:root` light and dark token blocks), `prototype/parts/2-shell.html` (Today hero meta), `prototype/parts/7-js.html` (`runCheck()`), `prototype/parts/9-i18n.html` and `8-ar.html` (dictionary entries for the changed Dutch strings), `kompas-ui-spec.md` §2 (tokens), §5.2 (hero meta), §5.3 (check rule), §11.2, §12 (decisions), then regenerated `design/`, `theme/`, `i18n/`.

These are `docs/DECISIONS.md` #15, #16 and #18. Doing them before D1 keeps every reference image stable for the rest of the build.

- [ ] **Step 1: Tokens.** In both `:root` blocks of `1-head.html` add `--color-camera:#0B0F17;` and `--color-hero-negative-1:#8E1F1A;` (dark block: same values). Replace the literals in `.camera{…background:#0B0F17…}` and `.hero.negative{background:linear-gradient(135deg,#8E1F1A,var(--color-over))}` with `var(--color-camera)` and `var(--color-hero-negative-1)`. Add both to the token table in `kompas-ui-spec.md` §2.
- [ ] **Step 2: Hero meta and salary (rulings #15 and A).** In `2-shell.html` change `€ 23 per dag, nog 11 dagen tot salaris` to `€ 37 per dag, nog 11 dagen tot salaris`; change the demo salary from € 2.450 to € 3.300 wherever it is the *current* salary: the 24 aug income row in `7-js.html` `TX` (`amt: 2450.00` → `3300.00`), the plan-income header `€ 2.450 per maand · salarisdag de 24e`, the Salaris source row `+ € 2.450,00` and the `Gezien` row for 24 aug (earlier months stay 2.450: a raise on 24 Aug), the IncomeEdit sheet value `2450,00`, the setup/nopayday banners `Gevonden: € 2.450 op de 24e`, the explain sheet's `Inkomen deze periode` line, the design-system page sample, and the `Salaris verwacht vandaag` notification if it names the amount; update the EN/AR dictionary entries for each changed Dutch string (grep `2.450` in parts 8, 9, 10). Correct `kompas-ui-spec.md` §11.2: salary € 3.300 and the sum `3.300 − 1.830 − 165 − 250 − 642,70 = € 412,30`; update the EN entry in `9-i18n.html` (`'€ 37 per dag, nog 11 dagen tot salaris':'€ 37 per day, 11 days to payday'`) and the AR entry in `8-ar.html` (same key, Arabic text with the digits unchanged). Leave `€ 23 vandaag` in the notification examples alone. Update `kompas-ui-spec.md` §11.2 ("→ € 37 per day (11 days); € 37,48 in the explain sheet") and §5.2.
- [ ] **Step 3: Check rule.** Rewrite `runCheck()` in `7-js.html` to phone spec §11.5: `safeAfter = safe − amount`, `dailyAfter = max(0, safeAfter) / daysLeft`, `categoryAfter = (spent + amount) / limit` when a category is chosen; verdict `fine` if `safeAfter ≥ 0 && categoryAfter ≤ 1`, `tight` if `safeAfter ≥ 0 && (categoryAfter > 1 || dailyAfter < 0.5 × daily)`, `over` otherwise. With the demo inputs (€ 80, Kleding 96/150) the verdict word becomes `Krap.` and the second line `Kleding staat dan op € 176 van € 150.` Update `kompas-ui-spec.md` §5.3 to quote §11.5.
- [ ] **Step 4: Rebuild and regenerate.** `python prototype/build.py`, `node tools/design-sync/extract.mjs`, recapture references per `tools/design-sync/README.md` (expected changes: `today.png` in en/nl/ar, `sh-check.png`; `scan-camera` and `today-negative` must be pixel-identical since only the token name changed — verify with `git diff --stat design/reference`), `node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs && node tools/design-sync/check-drift.mjs` → `no drift`. Confirm `theme/tokens.ts` now exports `camera` and `hero-negative-1` in both themes.
- [ ] **Step 5: Add to `kompas-ui-spec.md` §12** three lines: "Per-day allowance = safe-to-spend ÷ days left, floored (17 Sep 2026)", "Pre-purchase check follows phone spec §11.5", "Tokens camera and hero-negative-1 added". Re-push the changed frames with the Figma plugin (`prototype/figma-plugin/README.md`).
- [ ] **Step 6: Commit** prototype, spec, `design/`, `theme/`, `i18n/` together:

```powershell
git add prototype kompas-ui-spec.md design theme i18n
git commit -m "Stage 0: prototype corrections from owner decisions 15, 16, 18 (hero per-day, check rule, tokens)"
```

---

## Stage exit checklist

- `npm run typecheck`, `npm test`, `npm run drift` all green.
- `http://localhost:8081/?demo=1&lang=ar` renders the Today stub in RTL with the demo state seeded (no `db-error`).
- `KOMPAS_ALL=1` visual run executes 183 tests (all failing on mismatch, none erroring).
- APK installed on the owner's phone.
- `docs/DECISIONS.md` execution facts recorded; Task 14 references regenerated and `git diff --stat design/reference` shows only the four expected files.

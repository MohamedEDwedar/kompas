# Jumbo through jumbo.com Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jumbo store receipts (and completed online orders) reach Kompas through jumbo.com — a kept WebView session and an in-page fetch — instead of the firewall-blocked app API.

**Architecture:** Sign-in in a non-incognito WebView on jumbo.com (Auth0). A hidden WebView on www.jumbo.com runs the site's two persisted GraphQL queries with its client headers and hands the JSON back. A till-print parser turns `GetDigitalReceipt`'s IBM print lines into receipt items. Query ids and client headers live in `config/jumbo.json`.

**Tech Stack:** Expo SDK 57 / React Native, react-native-webview 13.16, drizzle-orm with SQLite, Jest.

**Spec:** `docs/superpowers/specs/2026-10-04-jumbo-web-source-design.md`

## Global Constraints
- Branch `jumbo-web`, cut from `shops-repair`. Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` (subagents).
- UI copy: prototype first (`prototype/parts/`), NL/AR above the anchors in `prototype/parts/10-extra-i18n.html`, then the generators; never hand-edit `theme/`, `i18n/`, `design/`; `node tools/design-sync/check-drift.mjs` → no drift.
- Never log or store cookies, client headers' values beyond config, receipt raw text in logs, or the owner's personal fields.
- Fixture: the owner's scrubbed receipt `tests/fixtures/jumbo/receipt-4003.txt` (copied from the controller's scratchpad `fixtures/jumbo-receipt-4003.txt`).
- Store id `jumbo` and `receipts.source = 'jumbo'` stay; existing Jumbo receipts (none on the owner's devices) need no migration.

## Review Focus
1. A product line whose name contains digits or a size ("TADIM ZONPIT GEZ 270", "VOLLE MELK 1.0 L") — the amount is only the last number on the line.
2. A discount line directly after a multi-buy ("RADIJS ZAKJES / 2 X 0,95 1,90 / Persoonlijke Aanb -0,38") — lands on that product.
3. Cash rounding ("Afronding -0,02") and payment lines after "Totaal" — never items, never the total.
4. A jumbo.com session that expired mid-sync — the source shows signed out, no failure alert, nothing half-stored.
5. The app in the background (no bridge) — Jumbo is skipped quietly, the other stores sync.

---

### Task 1: Till print parser
**Files:** Create `src/integrations/receipts/jumbo/till.ts`; Test `src/integrations/receipts/__tests__/jumboTill.test.ts`; fixture `tests/fixtures/jumbo/receipt-4003.txt`.
**Interfaces — Produces:** `export function tillLines(image: unknown): string[]` (walks `documents → … → textLines[].texts[].text`, one string per text line); `export function parseJumboTill(lines: string[]): { items: NormalisedReceipt['items']; total_cents: number }` (throws `Error('jumbo: no receipt lines')` without the header).
- [ ] Step 1: tests — the fixture gives exactly the 15 items of spec §3.4 (names, qty, unit_price_cents for the 2× lines, line_total_cents, discount_cents 38 on RADIJS ZAKJES and 160 on ZESPRI KIWI SUNG VP), total_cents 4003, Σ(line − discount) = 4003; "WIT PUNTJE 12ST P 2,39" → name "WIT PUNTJE 12ST", 239; synthetic: `BANANEN` + `  1,234 kg X 1,99   2,46` → qty 1.234, unit 'kg', unit_price 199, line 246; `STATIEGELD 0,15` → own item 15; `EMBALLAGE -0,25` → own item −25; lines after `Totaal` ignored; no header → throws. `tillLines` on a nested two-section sample returns the lines in order.
- [ ] Step 2: run → FAIL. Step 3: implement (regex over lines, `parseEuro`-style amount parse with comma decimals). Step 4: run → PASS. Step 5: commit "Jumbo web: till print parser".

### Task 2: The hidden fetcher (JumboBridge)
**Files:** Create `src/integrations/receipts/jumbo/bridge.ts` (the API + a module-level registry), `src/components/JumboBridge.tsx` (the 1×1 invisible WebView); Modify the app root layout (`app/_layout.tsx`) to mount it on native only; Test `src/components/__tests__/JumboBridge.test.tsx`.
**Interfaces — Produces:** `export class BridgeUnavailable extends Error {}`; `export const jumboBridge: { get(path: string, headers: Record<string, string>): Promise<{ status: number; body: string }>; clearSession(): Promise<void> }` — rejects `BridgeUnavailable` when no WebView is mounted and ready; one request at a time (queue); 20 s timeout → `Error('jumbo bridge timeout')`. The component loads `https://www.jumbo.com/`, `sharedCookiesEnabled`, `incognito={false}`, injects `fetch(path,{credentials:'include',headers}).then(r=>r.text().then(t=>post({id,status:r.status,body:t})))`, and resolves by id in `onMessage`. `clearSession` clears jumbo.com cookies (use the WebView's cookie API available in the project, else `CookieManager` if already a dependency; if neither, navigate the bridge to `https://www.jumbo.com/api/auth/logout`).
- [ ] Step 1: tests with a mocked `react-native-webview` (the repo's existing mock if any): get before ready → BridgeUnavailable; get after onLoadEnd → injected script contains the path; a posted message with the id resolves `{status, body}`; two gets run one after the other; no reply in 20 s (fake timers) → timeout. Step 2: FAIL. Step 3: implement. Step 4: PASS. Step 5: commit "Jumbo web: a hidden jumbo.com page runs the site's requests".

### Task 3: Sign-in with a kept session + Settings copy
**Files:** Modify `src/screens/settings/WebViewLogin.tsx` (a `keepSession` flag: `incognito={!keepSession}`, `sharedCookiesEnabled={keepSession}`), the Jumbo login route path (`app/(tabs)/settings/receipts/login/[source].tsx` / `Receipts.tsx` as needed) so Jumbo uses `ctx.openWebView({ startUrl: 'https://www.jumbo.com/api/auth/login?sourceUrl=%2Faccount%2Fmijn%2Fjumbo', redirectPrefix: 'https://www.jumbo.com/account/mijn', title: 'Jumbo', keepSession: true })` instead of the credentials sheet; prototype copy "store receipts and online orders" for the signed-out sub (replacing "online orders only"), NL/AR; Tests in `src/screens/settings/__tests__/`.
**Interfaces — Consumes:** `openWebView` context of the receipt sources (`src/integrations/receipts/source.ts`); add `keepSession?: boolean` to its options type.
- [ ] Step 1: tests — `keepSession` renders a non-incognito WebView with shared cookies; reaching `https://www.jumbo.com/account/mijn/jumbo` finishes the login with that URL; `https://auth.jumbo.com/u/login…` loads; an `intent:` URL is refused (existing https-only rule). The Jumbo row's signed-out sub shows the new string in en/nl/ar. Step 2: FAIL. Step 3: implement (prototype → generators → code). Step 4: PASS + check-drift. Step 5: commit "Jumbo web: sign in on jumbo.com, session kept".

### Task 4: The source over the bridge
**Files:** Rewrite `src/integrations/receipts/jumbo/index.ts` and `client.ts` (delete the mobile-API code and its tests/fixtures under `tests/fixtures/stores/jumbo` that only cover it), create `config/jumbo.json` (spec §3.3 values); Tests `src/integrations/receipts/__tests__/jumbo.test.ts` (rewritten).
**Interfaces — Consumes:** Task 1 `tillLines`, `parseJumboTill`; Task 2 `jumboBridge`, `BridgeUnavailable` (mock both in this task's tests by their signatures, so this task can run in parallel with 1 and 2). **Produces:** the `ReceiptSource` for `jumbo` with `auth: 'webview_oauth'`, `login(ctx)` per Task 3's options, `logout()` → `jumboBridge.clearSession()` + delete the `jumbo.signedIn` marker, `health()` from the marker and the last error, `listReceipts(since)`, `getReceipt(id)` per spec §3.3.
- [ ] Step 1: tests with a fake bridge — the list query URL carries `operationName=OnlineOrdersAndStoreReceipts`, the sha from config and the variables; headers carry the config client name/version and `x-source`; paging stops at `since` and at 10 pages; store receipts → `r:<transactionId>`, store name, Amsterdam day; online orders: only completed statuses, `o:<orderId>`, total cents; `getReceipt('r:…')` parses the fixture through `GetDigitalReceipt` (body built from the fixture lines as an IBM print JSON) → 15 items, total 4003, `raw` = the lines; `getReceipt('o:…')` → one "Online order" line with the total; 401 "No client headers" → StoreLoginError 'changed'; GraphQL `PersistedQueryNotFound` → 'changed'; 401 otherwise → NotLoggedIn and the marker cleared; BridgeUnavailable propagates as itself. In `syncReceipts`, a `BridgeUnavailable` skips the source without a failure (test there). Step 2: FAIL. Step 3: implement. Step 4: PASS (`npx jest src/integrations/receipts src/services/sync`) + tsc. Step 5: commit "Jumbo web: receipts and orders through jumbo.com".

### Task 5: Live check and status
- [ ] Rebuild the dev client only if a native change needs it (react-native-webview props are JS). On kompas-p8 with the owner: Settings → Receipts → Jumbo → sign in on jumbo.com; the row says signed in; sync; the 3 Oct €40.03 receipt shows 15 lines adding up (`adb` DB check + screenshot); sign out clears it. Update `docs/STATUS.md` (shops-repair entry: Jumbo now through jumbo.com). Commit "Jumbo web: status".

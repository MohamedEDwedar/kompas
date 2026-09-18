# Kompas Phase 10 — iOS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A TestFlight build of Kompas on an iPhone that passes the phone spec §28.3 checklist, with the notification planner capped at 56, iCloud as the iOS backup destination, and every platform adapter verified on iOS.

**Architecture:** No new features. The iOS-safe rules of phone spec §28.1 have applied since Phase 0; this phase audits that they held (every `Platform.OS` branch lives in `src/platform/`), fills the two iOS-only gaps (iCloud backup destination, notification cap planner), adds the iOS build configuration (`app.json` iOS keys, `eas.json` profiles, submit profile) and runs the manual checklist on a real iPhone.

**Tech Stack:** EAS Build (cloud iOS builds, no Mac), EAS Submit → TestFlight internal testing, expo-file-system (iCloud container), expo-secure-store (Keychain), expo-notifications, expo-web-browser (`ASWebAuthenticationSession`), expo-document-picker, jest-expo.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §6 (stage 10); `kompas-phone-spec.md` §28 (all), §12.3, §16.1–16.3, §4.3, §17 Phase 10. Read `AGENTS.md` first.

## Global Constraints

- Precondition (`docs/DECISIONS.md` #19): this phase starts only after the owner confirms an Apple Developer Program membership and an Expo (EAS) account. Until then nothing here is executed; the iOS-readiness rules from Stage 0 keep applying to every earlier phase.
- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- `Platform.OS` checks are allowed only inside `src/platform/` (phone spec §28.1.1). Task 1 enforces this with a grep in the drift check.
- Notification planner schedules at most **56** per reschedule (headroom of 8 under the iOS 64 cap); dropped candidates still land in the inbox (§28.1.2).
- Secrets: `keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY` on every `setItemAsync` (§28.1.4). Secrets are never in the backup (§16.1).
- Backup on iOS: iCloud container when enabled, else share sheet on manual backup; auto-backup on iOS = iCloud only; restore via document picker on both platforms (§28.1.3).
- Deep links use the custom scheme `kompas://` only; no universal links (§28.1.5). OAuth redirects go through `openAuthSessionAsync` with `scheme: "kompas"` declared in `app.json` (§28.1.6).
- Share-target into the Check sheet is Android-only; on iOS the Check sheet opens from Today only (§28.1.10). No Share Extension in v1.
- The centre Scan FAB stays; all screens identical to Android (§28.1.12). The Playwright visual test (web) must stay green; iOS changes touch no screen layout.
- One `version` string for both platforms; `ios.buildNumber` auto-incremented by EAS (§28.2).
- Apple Developer Program membership is required before Task 6; without it stop at Task 5 and report.
- Distribution stays single-owner internal TestFlight; nothing in §28.4 (privacy policy, OAuth verification, App Store review) is in scope.
- No hex/rgb literals outside `theme/`; no inline user-facing text; permission strings come from `i18n/<lang>.json` via a build script, not typed into `app.json` by hand.
- Commit after every task with the attribution lines from the session's system reminder.

## Interfaces assumed from earlier phases

- `src/platform/backupDestination.ts` (Phase 4): `export interface BackupDestination { kind: 'saf' | 'icloud' | 'share' | 'none'; label: string; write(name: string, bytes: Uint8Array): Promise<void>; list(): Promise<{ name: string; modifiedAt: string }[]>; remove(name: string): Promise<void> }` and `export function getBackupDestination(): Promise<BackupDestination>`.
- `src/app/backup/BackupService.ts` (Phase 4): `maybeBackup()`, `backupNow()`, `restore(fileUri: string, passphrase: string)`.
- `src/app/notifications/Scheduler.ts` (Phase 6a): `export interface Candidate { kind: AlertKind; at: string /* ISO */; title: string; body: string; route: string; severity: 'info' | 'warn' | 'critical' }`, `export function planNotifications(candidates: Candidate[], now: Date): Candidate[]` (pure), and `reschedule()` that calls `cancelAll` → `plan` → `scheduleNotificationAsync` per candidate.
- `src/integrations/secrets/secureStore.ts` (Phase 1): `setSecret(key, value)`, `getSecret(key)`, `deleteSecret(key)`.
- `src/integrations/bank/enableBanking.ts` (Phase 5) and `src/integrations/mail/*` (Phase 6c): consent via `WebBrowser.openAuthSessionAsync(url, 'kompas://bank/callback')` / `'kompas://mail/callback'`.
- `src/platform/openBankApp.ts` (Phase 6b), `src/platform/share.ts` (Phase 6b).
- `app/settings/backup.tsx` (D3): the Backup screen with destination row, passphrase, `Nu back-uppen`, `Herstellen`.
- `src/data/repos/settings.ts`: `getSetting<T>(db, key)`, `setSetting(db, key, value)`.

## File structure touched by this phase

```
tools/design-sync/check-drift.mjs             + Platform.OS-outside-platform/ rule
src/platform/*.ts                               audited; ios branches completed where stubbed
src/app/notifications/plan.ts                   NEW: capPlan() — priority order + 56 cap
src/app/notifications/__tests__/plan.test.ts    NEW
src/platform/backupDestination.ios.ts           NEW: iCloud container + share-sheet fallback
src/platform/__tests__/backupDestination.test.ts NEW
app/settings/backup.tsx                         iCloud toggle row (iOS only)
app.json                                        ios.* keys, locales, usesIcloudStorage, entitlements
tools/gen-ios-locales.mjs                       NEW: i18n → ios locale JSON (permission strings)
ios-locales/{en,nl,ar}.json                     generated
eas.json                                        NEW: build + submit profiles
docs/DECISIONS.md                               Apple team id, ASC app id, TestFlight group, checklist results
docs/ios-checklist.md                           NEW: §28.3 checklist with results
```

---

### Task 1: Platform adapter audit

**Files:**
- Modify: `tools/design-sync/check-drift.mjs`
- Modify (as found): `src/platform/*.ts`
- Create: `docs/ios-adapters.md`

**Interfaces:**
- Consumes: every `Platform.OS` / `Platform.select` use in `src/` and `app/`.
- Produces: a drift-check rule that fails on `Platform.OS`/`Platform.select` outside `src/platform/`, and `docs/ios-adapters.md` listing every adapter with its iOS implementation and how it was verified.

- [ ] **Step 1: Find every platform branch**

Run:
```powershell
Select-String -Path src\**\*.ts,src\**\*.tsx,app\**\*.tsx -Pattern 'Platform\.(OS|select)' | ForEach-Object { "$($_.Path):$($_.LineNumber)" }
```
Expected: hits only under `src\platform\`. Every hit elsewhere is moved behind an adapter in this task (the drift rule in Step 3 keeps it that way).

- [ ] **Step 2: Write the adapter table**

`docs/ios-adapters.md`, one row per adapter; fill the "iOS impl" column from the code and the "Check" column with the test or manual step used in this plan:

| Adapter | Android | iOS | Check |
|---|---|---|---|
| `platform/backupDestination` | SAF folder, silent writes | iCloud container (`Task 3`), share sheet fallback | unit test + checklist item 8 |
| `platform/restorePicker` | `expo-document-picker` | `expo-document-picker` (same) | checklist item 8 |
| `platform/secrets` | Keystore via `expo-secure-store` | Keychain via `expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY` | grep in Step 4 + checklist item 9 |
| `platform/largeSecret` (§16.3) | `documentDirectory/secrets/eb.key.enc` | same path (sandbox) | checklist item 3 |
| `platform/notifications` | channels `kompas-info/warn/critical` | no channels; `interruptionLevel: 'timeSensitive'` for critical; cap 56 (`Task 2`) | unit test + checklist item 6 |
| `platform/openBankApp` | package launch `com.abnamro.nl.mobile.payments` | URL scheme if known else App Store link `https://apps.apple.com/nl/app/id439713934` | checklist item 13 |
| `platform/share` | share-target intent → Check sheet | not registered; `canReceiveShares() === false` hides nothing (Check opens from Today) | manual: no crash on iOS start |
| `platform/camera` | `expo-camera` + gallery | same; `NSCameraUsageDescription`/`NSPhotoLibraryUsageDescription` (`Task 5`) | checklist item 1 |
| `platform/webviewLogin` (Lidl/AH) | `react-native-webview`, cookies shared | same; `sharedCookiesEnabled` true | checklist item 4 |
| `platform/authSession` | `openAuthSessionAsync` Custom Tabs | `ASWebAuthenticationSession`, scheme `kompas` | checklist items 3, 5 |
| `platform/backgroundFetch` (F30) | `expo-background-fetch` | `BGAppRefreshTask`, best-effort, off by default | manual: toggle stays off |
| `platform/fonts` | `expo-font` bundle | same | checklist item 10 |

- [ ] **Step 3: Add the drift rule**

Append to `tools/design-sync/check-drift.mjs` after the inline-text check:
```js
const platRe = /Platform\.(OS|select)\b/;
const platHits = [];
for (const f of files.filter(f => /\.(tsx?|jsx?)$/.test(f) && !/[\\/]src[\\/]platform[\\/]/.test(f))) {
  fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => { if (platRe.test(line)) platHits.push(`${path.relative(root, f)}:${i + 1}`); });
}
if (platHits.length) fail(`Platform.OS outside src/platform/ (phone spec §28.1.1): ${platHits.length}\n  ` + platHits.slice(0, 15).join('\n  ')); else if (files.length) ok('platform checks confined to src/platform/');
```

Run: `npm run drift` → Expected: the new line is `✓ platform checks confined to src/platform/` (fix any hit first by moving it into an adapter).

- [ ] **Step 4: Verify Keychain accessibility on every secret write**

Run: `Select-String -Path src\**\*.ts -Pattern 'setItemAsync\('` → every hit must be inside `src/integrations/secrets/secureStore.ts` (or `src/platform/secrets.ts`) and pass `{ keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }`. If the option is missing, add it in `setSecret`:
```ts
import * as SecureStore from 'expo-secure-store';
export async function setSecret(key: string, value: string) {
  await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}
```
Add a test in `src/integrations/secrets/__tests__/secureStore.test.ts` that mocks `expo-secure-store` and asserts the option object on the call.

- [ ] **Step 5: Commit**

```powershell
git add tools/design-sync/check-drift.mjs docs/ios-adapters.md src
git commit -m "Phase 10: platform adapter audit and drift rule for Platform.OS"
```

---

### Task 2: Notification planner cap (56) with priority ordering

**Files:**
- Create: `src/app/notifications/plan.ts`, `src/app/notifications/__tests__/plan.test.ts`
- Modify: `src/app/notifications/Scheduler.ts` (call `capPlan` before scheduling; write `dropped` to the inbox only)

**Interfaces:**
- Consumes: `Candidate` from `Scheduler.ts`.
- Produces:
  ```ts
  export const IOS_CAP = 56;
  export const PRIORITY: Record<AlertKind, number>; // lower = scheduled first
  export function capPlan(candidates: Candidate[], cap?: number): { scheduled: Candidate[]; dropped: Candidate[] };
  ```
  Order (phone spec §28.1.2): severity `critical` first; then kinds `commitment_due`, `commitment_risk`, `liability_due`, `payday_save`, `wish_decide`, `weekly_review`, `daily_allowance`, then `contract_expiring`, `bank_session_expiring`, `stale_data`, `valid_until`, `calendar_upcoming`, everything else; ties broken by `at` ascending (nearest first). Applied on both platforms (same behaviour everywhere; Android has no cap but 56 in 7 days is plenty).

- [ ] **Step 1: Write the failing test**

`src/app/notifications/__tests__/plan.test.ts`:
```ts
import { capPlan, IOS_CAP } from '../plan';
import type { Candidate } from '../Scheduler';

const day = (d: number, h = 8) => new Date(Date.UTC(2026, 8, 13 + d, h)).toISOString();
const c = (kind: Candidate['kind'], at: string, severity: Candidate['severity'] = 'info'): Candidate => ({ kind, at, title: kind, body: '', route: '/', severity });

function syntheticWeek(): Candidate[] {
  const out: Candidate[] = [];
  for (let d = 0; d < 7; d++) {
    out.push(c('daily_allowance', day(d, 7)));
    for (let i = 0; i < 6; i++) out.push(c('calendar_upcoming', day(d, 9 + i)));        // 42 nudges
    out.push(c('contract_expiring', day(d, 10)), c('bank_session_expiring', day(d, 11)), c('stale_data', day(d, 12)));
  }
  out.push(c('commitment_risk', day(3, 8), 'critical'), c('commitment_due', day(1, 7)), c('commitment_due', day(4, 7)),
           c('payday_save', day(6, 8)), c('wish_decide', day(2, 8)), c('weekly_review', day(6, 18)),
           c('liability_due', day(5, 8)), c('valid_until', day(2, 9)));
  return out; // 7 + 42 + 21 + 8 = 78; add 12 more calendar rows to reach 90
}

test('a 90-candidate week is capped at 56 and drops the low-priority tail', () => {
  const week = [...syntheticWeek(), ...Array.from({ length: 12 }, (_, i) => c('calendar_upcoming', day(i % 7, 20)))];
  expect(week).toHaveLength(90);
  const { scheduled, dropped } = capPlan(week);
  expect(scheduled).toHaveLength(IOS_CAP);
  expect(dropped).toHaveLength(90 - IOS_CAP);
  expect(scheduled[0].severity).toBe('critical');
  expect(scheduled.slice(0, 9).map((x) => x.kind)).toEqual(['commitment_risk', 'commitment_due', 'commitment_due', 'liability_due', 'payday_save', 'wish_decide', 'weekly_review', 'daily_allowance', 'daily_allowance']);
  expect(dropped.every((x) => ['calendar_upcoming', 'contract_expiring', 'bank_session_expiring', 'stale_data', 'valid_until'].includes(x.kind))).toBe(true);
});
test('under the cap nothing is dropped and order is by priority then time', () => {
  const { scheduled, dropped } = capPlan([c('daily_allowance', day(1)), c('commitment_due', day(2)), c('commitment_due', day(0))]);
  expect(dropped).toEqual([]);
  expect(scheduled.map((x) => x.at)).toEqual([day(0), day(2), day(1)]);
});
test('same-priority ties keep the nearest first', () => {
  const { scheduled } = capPlan([c('stale_data', day(5)), c('stale_data', day(1))], 1);
  expect(scheduled[0].at).toBe(day(1));
});
```

- [ ] **Step 2: Run it**

Run: `npx jest src/app/notifications` → Expected: FAIL, `../plan` not found.

- [ ] **Step 3: Implement `plan.ts`**

```ts
import type { Candidate } from './Scheduler';
export const IOS_CAP = 56; // iOS allows 64 pending; keep 8 headroom (phone spec §28.1.2)

const ORDER = ['commitment_due', 'commitment_risk', 'liability_due', 'payday_save', 'wish_decide', 'weekly_review', 'daily_allowance',
  'contract_expiring', 'bank_session_expiring', 'stale_data', 'valid_until', 'calendar_upcoming'] as const;
export const PRIORITY: Record<string, number> = Object.fromEntries(ORDER.map((k, i) => [k, i + 1]));
const rank = (c: Candidate) => (c.severity === 'critical' ? 0 : PRIORITY[c.kind] ?? ORDER.length + 1);

export function capPlan(candidates: Candidate[], cap = IOS_CAP): { scheduled: Candidate[]; dropped: Candidate[] } {
  const sorted = [...candidates].sort((a, b) => rank(a) - rank(b) || a.at.localeCompare(b.at));
  return { scheduled: sorted.slice(0, cap), dropped: sorted.slice(cap) };
}
```

- [ ] **Step 4: Wire into `reschedule()`**

In `Scheduler.ts`, after `planNotifications(...)`:
```ts
const { scheduled, dropped } = capPlan(planned);
for (const d of dropped) log.info('notification dropped by cap', { kind: d.kind, at: d.at }); // inbox row already exists from evaluateAlerts()
for (const s of scheduled) { /* existing scheduleNotificationAsync call */ }
```
Critical candidates on iOS get `content.interruptionLevel: 'timeSensitive'` inside `src/platform/notifications.ts` (Android keeps its `kompas-critical` channel).

- [ ] **Step 5: Run tests, commit**

Run: `npx jest src/app/notifications && npm run typecheck` → pass.
```powershell
git add src/app/notifications src/platform/notifications.ts
git commit -m "Phase 10: notification planner capped at 56 with priority order"
```

---

### Task 3: iCloud backup destination

**Files:**
- Create: `src/platform/backupDestination.ios.ts`, `src/platform/__tests__/backupDestination.test.ts`
- Modify: `src/platform/backupDestination.ts` (select by platform), `app/settings/backup.tsx`, `src/app/backup/BackupService.ts` (auto-backup on iOS only when destination is `icloud`)
- Modify: `app.json` (`ios.usesIcloudStorage`, entitlements — done in Task 5, referenced here)

**Interfaces:**
- Produces: on iOS `getBackupDestination()` returns `{ kind: 'icloud' }` when `settings.backup.icloud === true` and the container is available, `{ kind: 'share' }` otherwise. iCloud path: `FileSystem.documentDirectory` is the app sandbox; the iCloud container is exposed by the `usesIcloudStorage` capability as `<containerId>/Documents/`. `expo-file-system` has no iCloud URL helper: resolve it with a 10-line native-free approach: the entitlement makes the ubiquity container appear at `~/Library/Mobile Documents/iCloud~nl~kompas~app/Documents/`; on device that path is `FileSystem.documentDirectory.replace(/\/Documents\/$/, '/Library/Mobile Documents/iCloud~nl~kompas~app/Documents/')` — **verify on device in Task 7**; if the directory does not exist after `makeDirectoryAsync({ intermediates: true })`, fall back to `share` and record it in `docs/DECISIONS.md` (the upgrade path is a small Expo module wrapping `FileManager.url(forUbiquityContainerIdentifier:)`).

- [ ] **Step 1: Write the failing test**

`src/platform/__tests__/backupDestination.test.ts`:
```ts
jest.mock('expo-file-system', () => ({ documentDirectory: 'file:///var/mobile/Containers/Data/Application/X/Documents/', getInfoAsync: jest.fn(), makeDirectoryAsync: jest.fn(), writeAsStringAsync: jest.fn(), readDirectoryAsync: jest.fn(async () => ['kompas-backup-20260913-1402.enc']), deleteAsync: jest.fn(), EncodingType: { Base64: 'base64' } }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(), isAvailableAsync: jest.fn(async () => true) }));
import * as FS from 'expo-file-system';
import { icloudDir, iosDestination } from '../backupDestination.ios';

test('icloud dir is derived from the sandbox documentDirectory', () => {
  expect(icloudDir()).toBe('file:///var/mobile/Containers/Data/Application/X/Library/Mobile Documents/iCloud~nl~kompas~app/Documents/');
});
test('icloud destination lists and writes into the container', async () => {
  (FS.getInfoAsync as jest.Mock).mockResolvedValue({ exists: true, isDirectory: true });
  const d = await iosDestination({ icloud: true });
  expect(d.kind).toBe('icloud');
  await d.write('kompas-backup-20260914-0900.enc', new Uint8Array([1, 2, 3]));
  expect(FS.writeAsStringAsync).toHaveBeenCalledWith(expect.stringContaining('iCloud~nl~kompas~app/Documents/kompas-backup-20260914-0900.enc'), expect.any(String), { encoding: 'base64' });
  expect(await d.list()).toEqual([{ name: 'kompas-backup-20260913-1402.enc', modifiedAt: expect.any(String) }]);
});
test('without icloud the destination is the share sheet', async () => {
  const d = await iosDestination({ icloud: false });
  expect(d.kind).toBe('share');
});
test('icloud unavailable falls back to share', async () => {
  (FS.getInfoAsync as jest.Mock).mockResolvedValue({ exists: false });
  (FS.makeDirectoryAsync as jest.Mock).mockRejectedValue(new Error('no container'));
  const d = await iosDestination({ icloud: true });
  expect(d.kind).toBe('share');
});
```

- [ ] **Step 2: Run it**

Run: `npx jest src/platform` → Expected: FAIL, module not found.

- [ ] **Step 3: Implement `backupDestination.ios.ts`**

```ts
import * as FS from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { BackupDestination } from './backupDestination';
import { log } from '@/lib/log';
import { t } from '@/i18n';

const CONTAINER = 'iCloud~nl~kompas~app'; // ubiquity container id = bundle id with dots → ~, see app.json entitlements
export function icloudDir(): string {
  return FS.documentDirectory!.replace(/\/Documents\/$/, `/Library/Mobile Documents/${CONTAINER}/Documents/`);
}
const b64 = (bytes: Uint8Array) => globalThis.btoa(String.fromCharCode(...bytes)); // ponytail: fine for ≤ 10 MB backups; chunk if images make it bigger

async function icloudAvailable(): Promise<boolean> {
  try {
    const info = await FS.getInfoAsync(icloudDir());
    if (info.exists) return true;
    await FS.makeDirectoryAsync(icloudDir(), { intermediates: true });
    return (await FS.getInfoAsync(icloudDir())).exists;
  } catch (e) { log.warn('icloud container unavailable', String(e)); return false; }
}

const shareDestination: BackupDestination = {
  kind: 'share', label: t('delen'),
  async write(name, bytes) {
    const tmp = FS.cacheDirectory + name;
    await FS.writeAsStringAsync(tmp, b64(bytes), { encoding: FS.EncodingType.Base64 });
    await Sharing.shareAsync(tmp, { UTI: 'public.data' });
  },
  async list() { return []; },
  async remove() {},
};

export async function iosDestination(opts: { icloud: boolean }): Promise<BackupDestination> {
  if (!opts.icloud || !(await icloudAvailable())) return shareDestination;
  const dir = icloudDir();
  return {
    kind: 'icloud', label: 'iCloud Drive',
    async write(name, bytes) { await FS.writeAsStringAsync(dir + name, b64(bytes), { encoding: FS.EncodingType.Base64 }); },
    async list() {
      const names = (await FS.readDirectoryAsync(dir)).filter((n) => n.endsWith('.enc'));
      return Promise.all(names.map(async (name) => ({ name, modifiedAt: new Date(((await FS.getInfoAsync(dir + name)) as any).modificationTime * 1000 || 0).toISOString() })));
    },
    async remove(name) { await FS.deleteAsync(dir + name, { idempotent: true }); },
  };
}
```
Add the string id `delen` (NL "Delen", EN "Share", AR) through the prototype dictionaries if it does not exist (`AGENTS.md` §3 three-languages rule), then regenerate `i18n/`.

In `src/platform/backupDestination.ts` select the implementation:
```ts
export async function getBackupDestination(): Promise<BackupDestination> {
  const s = (await getSetting<{ icloud?: boolean; safUri?: string }>(getDb(), 'backup')) ?? {};
  if (Platform.OS === 'ios') return (await import('./backupDestination.ios')).iosDestination({ icloud: !!s.icloud });
  return androidDestination(s.safUri);
}
```
In `BackupService.maybeBackup()`: on iOS, skip auto-backup unless `destination.kind === 'icloud'` (§28.1.3); manual `backupNow()` uses whatever `getBackupDestination()` returns. Keep the "last 14" pruning on `list()`/`remove()` for `icloud`.

- [ ] **Step 4: Settings → Backup: iCloud row on iOS**

In `app/settings/backup.tsx`, the destination `ListRow` shows on iOS a `Switch` labelled `t('icloud-drive')` with sub `t('automatische-back-up-alleen-via-icloud')` (add both ids through the prototype: NL "iCloud Drive" / "Automatische back-up alleen via iCloud", EN "iCloud Drive" / "Automatic backup only via iCloud", AR) bound to `settings.backup.icloud`; when off, the row's value reads `t('delen')`. The Android SAF folder row is unchanged. The web visual test renders the Android variant (`Platform.OS === 'web'` takes the Android branch inside `src/platform/`), so reference images are unaffected.

- [ ] **Step 5: Run tests, typecheck, drift; commit**

Run: `npx jest src/platform && npm run typecheck && npm run drift` → pass, `no drift`.
```powershell
git add src/platform src/app/backup app/settings/backup.tsx prototype design i18n
git commit -m "Phase 10: iCloud backup destination with share-sheet fallback"
```

---

### Task 4: Scheme-based OAuth redirect verification

**Files:**
- Create: `src/platform/__tests__/authSession.test.ts`
- Modify (if needed): `src/platform/authSession.ts`, `app/auth/bank-callback.tsx`, `app/auth/mail-callback.tsx`

**Interfaces:**
- Consumes: `openAuthSession(url: string, redirect: 'kompas://bank/callback' | 'kompas://mail/callback' | 'kompas://store/callback'): Promise<{ type: 'success'; url: string } | { type: 'cancel' | 'dismiss' }>` in `src/platform/authSession.ts`.
- Produces: proof that every OAuth entry point passes a `kompas://` redirect and that the callback routes parse `code`/`state` on iOS the same way as Android.

- [ ] **Step 1: Write the failing test**

```ts
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn(async () => ({ type: 'success', url: 'kompas://bank/callback?code=abc&state=xyz' })), maybeCompleteAuthSession: jest.fn() }));
import * as WB from 'expo-web-browser';
import { openAuthSession } from '../authSession';
import { parseCallback } from '@/integrations/bank/enableBanking';

test('auth session always redirects to the kompas scheme and prefers ephemeral sessions', async () => {
  const r = await openAuthSession('https://api.enablebanking.com/auth?x=1', 'kompas://bank/callback');
  expect(WB.openAuthSessionAsync).toHaveBeenCalledWith('https://api.enablebanking.com/auth?x=1', 'kompas://bank/callback', expect.objectContaining({ preferEphemeralSession: true }));
  expect(r.type).toBe('success');
  expect(parseCallback((r as any).url)).toEqual({ code: 'abc', state: 'xyz' });
});
test('every integration uses a kompas:// redirect', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const files = ['src/integrations/bank/enableBanking.ts', 'src/integrations/mail/gmail.ts', 'src/integrations/mail/graph.ts'].map((f) => fs.readFileSync(path.join(process.cwd(), f), 'utf8'));
  for (const src of files) expect(src).toMatch(/kompas:\/\/(bank|mail)\/callback/);
});
```

- [ ] **Step 2: Run it** → `npx jest src/platform/__tests__/authSession` → FAIL if `preferEphemeralSession` is not passed or a redirect is not `kompas://`.

- [ ] **Step 3: Fix `authSession.ts`**

```ts
import * as WebBrowser from 'expo-web-browser';
WebBrowser.maybeCompleteAuthSession();
export async function openAuthSession(url: string, redirect: `kompas://${string}`) {
  return WebBrowser.openAuthSessionAsync(url, redirect, { preferEphemeralSession: true, showInRecents: false });
}
```
(`preferEphemeralSession` is iOS-only and makes `ASWebAuthenticationSession` skip the "wants to sign in" cookie-sharing prompt where allowed; bank consent works either way.) Confirm `app.json` has `"scheme": "kompas"` (set in Stage 0).

- [ ] **Step 4: Run, commit**

```powershell
git add src/platform/authSession.ts src/platform/__tests__/authSession.test.ts
git commit -m "Phase 10: verify scheme-based OAuth redirects for iOS"
```

---

### Task 5: `app.json` iOS keys, localized permission strings, `eas.json`

**Files:**
- Create: `tools/gen-ios-locales.mjs`, `ios-locales/en.json`, `ios-locales/nl.json`, `ios-locales/ar.json` (generated), `eas.json`
- Modify: `app.json`, `package.json` (scripts), `.gitignore` (nothing new; `ios/` already ignored)

**Interfaces:**
- Produces: `app.json` `ios` block below; three locale files feeding `expo.locales`; `eas.json` with `development`, `preview`, `production` build profiles and a `production` submit profile.

- [ ] **Step 1: Add the permission strings through the prototype**

Add three Dutch strings with EN and AR entries (`prototype/parts/10-extra-i18n.html` for EN/AR, Dutch is the key), then rebuild and regenerate:
- `Kompas maakt foto's van kassabonnen om artikelen en prijzen te lezen.` → EN `Kompas photographs receipts to read items and prices.`
- `Kompas kiest bonfoto's uit je galerij.` → EN `Kompas picks receipt photos from your gallery.`
- `Kompas meldt je dagbudget, vaste lasten en salarisdag.` → EN `Kompas notifies you about your daily allowance, fixed costs and payday.`

```powershell
python prototype/build.py; node tools/design-sync/extract.mjs; node tools/design-sync/gen-theme.mjs; node tools/design-sync/gen-strings.mjs; node tools/design-sync/check-drift.mjs
```
Expected: `no drift`; `i18n/nl.json` now has ids `kompas-maakt-foto-s-van-kassabonnen-om-artikelen-en-prijzen-te-lezen` (check the exact slug with `node -e "const n=require('./i18n/nl.json');console.log(Object.keys(n).filter(k=>k.startsWith('kompas-m')))"`), and the gallery and notification ids.

- [ ] **Step 2: Write the locale generator**

`tools/gen-ios-locales.mjs`:
```js
#!/usr/bin/env node
// i18n/<lang>.json → ios-locales/<lang>.json for expo.locales (permission strings only; the app UI is localized at runtime).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IDS = {
  NSCameraUsageDescription: 'kompas-maakt-foto-s-van-kassabonnen-om-artikelen-en-prijzen-te-lezen',
  NSPhotoLibraryUsageDescription: 'kompas-kiest-bonfoto-s-uit-je-galerij',
  NSUserNotificationsUsageDescription: 'kompas-meldt-je-dagbudget-vaste-lasten-en-salarisdag',
};
fs.mkdirSync(path.join(root, 'ios-locales'), { recursive: true });
for (const lang of ['en', 'nl', 'ar']) {
  const dict = JSON.parse(fs.readFileSync(path.join(root, `i18n/${lang}.json`), 'utf8'));
  const ios = Object.fromEntries(Object.entries(IDS).map(([k, id]) => { if (!dict[id]) throw new Error(`${lang}: missing ${id}`); return [k, dict[id]]; }));
  fs.writeFileSync(path.join(root, `ios-locales/${lang}.json`), JSON.stringify({ ios: { CFBundleDisplayName: 'Kompas', ...ios } }, null, 2) + '\n');
}
console.log('ios-locales written for en, nl, ar');
```
Run: `node tools/gen-ios-locales.mjs` → Expected: `ios-locales written for en, nl, ar`. Add `"ios:locales": "node tools/gen-ios-locales.mjs"` to `package.json` scripts and the command to `tools/design-sync/README.md` "Regenerate after a prototype change".

- [ ] **Step 3: `app.json` iOS block**

Replace the `ios` object and add `locales` (keep all existing keys):
```json
{
  "expo": {
    "scheme": "kompas",
    "version": "0.1.0",
    "ios": {
      "bundleIdentifier": "nl.kompas.app",
      "supportsTablet": false,
      "usesIcloudStorage": true,
      "config": { "usesNonExemptEncryption": false },
      "infoPlist": {
        "CFBundleAllowMixedLocalizations": true,
        "NSCameraUsageDescription": "Kompas photographs receipts to read items and prices.",
        "NSPhotoLibraryUsageDescription": "Kompas picks receipt photos from your gallery.",
        "UIBackgroundModes": []
      },
      "entitlements": {
        "com.apple.developer.icloud-container-identifiers": ["iCloud.nl.kompas.app"],
        "com.apple.developer.icloud-services": ["CloudDocuments"],
        "com.apple.developer.ubiquity-container-identifiers": ["iCloud.nl.kompas.app"]
      }
    },
    "locales": { "en": "./ios-locales/en.json", "nl": "./ios-locales/nl.json", "ar": "./ios-locales/ar.json" }
  }
}
```
Notes: the English `infoPlist` strings are the fallback; the locale files override per language. `usesNonExemptEncryption: false` answers the App Store Connect export-compliance prompt (the app uses only standard HTTPS and OS crypto). If F30 was enabled in Phase 9, add `"fetch"` to `UIBackgroundModes`; otherwise keep it empty. `Task 3`'s `CONTAINER` constant must match the container id in `Mobile Documents` form: `iCloud.nl.kompas.app` appears on disk as `iCloud~nl~kompas~app` — verify in Task 7 Step 3.

- [ ] **Step 4: `eas.json`**

```json
{
  "cli": { "version": ">= 12.0.0", "appVersionSource": "remote" },
  "build": {
    "development": { "developmentClient": true, "distribution": "internal", "ios": { "simulator": false }, "autoIncrement": true },
    "preview": { "distribution": "internal", "autoIncrement": true },
    "production": { "autoIncrement": true }
  },
  "submit": {
    "production": { "ios": { "appleId": "OWNER_APPLE_ID", "ascAppId": "ASC_APP_ID", "appleTeamId": "APPLE_TEAM_ID" } }
  }
}
```
Replace the three placeholders with the owner's values in Task 6 Step 1 (they are not secrets, but the owner supplies them). `appVersionSource: remote` lets EAS own `ios.buildNumber` and `android.versionCode` (§28.2, one `version` string in `app.json`).

- [ ] **Step 5: Typecheck, drift, commit**

Run: `npm run typecheck && npm run drift` → pass.
```powershell
git add app.json eas.json tools/gen-ios-locales.mjs ios-locales package.json tools/design-sync/README.md prototype design i18n
git commit -m "Phase 10: iOS app config, localized permission strings, EAS profiles"
```

---

### Task 6: EAS iOS build and TestFlight internal distribution

**Files:**
- Modify: `eas.json` (owner ids), `docs/DECISIONS.md`

Prerequisites: Apple Developer Program membership active; an Expo account logged in (`npx eas-cli login`); the owner's iPhone UDID for the development build (EAS collects it via the ad-hoc provisioning link).

- [ ] **Step 1: Fill the submit profile and register the app**

Run: `npx eas-cli whoami` → Expected: the owner's Expo username. Put the Apple ID, App Store Connect app id and team id into `eas.json` (`Task 5 Step 4`). Record them in `docs/DECISIONS.md` under "iOS".

- [ ] **Step 2: Development build on the phone**

```powershell
npx eas-cli device:create            # follow the link on the iPhone to register its UDID
npx eas-cli build --platform ios --profile development
```
Expected: a build URL; install via the QR/link on the iPhone; open it, start `npx expo start --dev-client`, connect. Today renders with the tab bar and centre FAB (raised centre item, §28.1.12).

- [ ] **Step 3: Preview (internal) build**

```powershell
npx eas-cli build --platform ios --profile preview
```
Expected: an ad-hoc `.ipa` installable on registered devices without the dev client; used for the checklist in Task 7 when a release-like build is needed (notifications with the app closed).

- [ ] **Step 4: Production build and TestFlight submit**

```powershell
npx eas-cli build --platform ios --profile production --auto-submit
```
Expected: build appears in App Store Connect → TestFlight; create an **internal** tester group "Kompas owner" and add the owner's Apple ID; the build becomes installable through the TestFlight app without review. Builds expire after 90 days; note the expiry date in `docs/DECISIONS.md`.

- [ ] **Step 5: Commit**

```powershell
git add eas.json docs/DECISIONS.md
git commit -m "Phase 10: EAS iOS builds and TestFlight internal group"
```

---

### Task 7: §28.3 checklist on the iPhone

**Files:**
- Create: `docs/ios-checklist.md` (results table)
- Modify: `docs/DECISIONS.md`, any adapter that fails

Run each item on the TestFlight (or preview) build. Record the result and the build number in `docs/ios-checklist.md`. A failing item is fixed in the adapter, re-tested and re-recorded; nothing is marked done with a known failure.

- [ ] **Step 1: Run the checklist**

| # | Item (phone spec §28.3) | How | Expected |
|---|---|---|---|
| 1 | Camera scan and gallery import | Scan FAB → take a photo of a real Lidl receipt; then Gallery → pick a receipt photo | Permission prompt shows the Dutch/English string from `ios-locales`; processing → review with items; total matches |
| 2 | Receipt review edits | Tap an item, change price, confirm | Sum line updates; receipt saved and linked; visible in Transactions |
| 3 | Enable Banking consent round-trip | Settings → Banken → Verbinden (ABN AMRO) | `ASWebAuthenticationSession` opens; after consent the app returns via `kompas://bank/callback`; accounts listed; next open pulls transactions. Also confirms the large-secret key file (§16.3) works in the iOS sandbox |
| 4 | Lidl/AH WebView logins | Settings → Bonnen → Lidl → Inloggen | Login completes in the WebView; token captured; receipts appear at next open |
| 5 | Gmail OAuth | Settings → E-mail → Gmail | Consent in the auth session; returns via `kompas://mail/callback`; senders proposed |
| 6 | Scheduled notifications with the app closed, cap 56 | After a sync, force-quit the app; wait for tomorrow's 07:30 allowance. Then in Diagnostics read "geplande meldingen" | Notification fires; Diagnostics count ≤ 56 (add the count to the Diagnostics screen if it is not there: `Notifications.getAllScheduledNotificationsAsync().length`) |
| 7 | Quiet hours | Set 22:00–07:00; schedule a non-critical alert in the window | Delivered at 07:00, not inside the window; a critical one still fires |
| 8 | iCloud backup written and restored on a second device | Backup → iCloud on → Nu back-uppen; on a second iPhone (or after delete-and-reinstall) Herstellen → pick the file from iCloud Drive → passphrase | File visible in Files → iCloud Drive → Kompas; restore replaces data; LLM key and bank must be re-entered (secrets not in backup) |
| 9 | SecureStore survives app update | Install a new TestFlight build over the old one | LLM key and bank session still present; no re-login |
| 10 | Dark/light theme | iOS Settings → Appearance toggle | App follows; fonts are IBM Plex (tabular figures in the hero) |
| 11 | Dynamic Type at 130 % | iOS Settings → Display → Text Size to the 130 % step | Nothing clipped on Today, Transactions, Plan; MoneyText never wraps |
| 12 | VoiceOver | Enable VoiceOver; swipe through Today | Hero reads the amount and meta; PaceRuler reads "Boodschappen, 312 van 480 euro, op schema" (accessibility label from D1 Task 3) |
| 13 | Deep link from a notification | Tap the payday or rent notification | Opens the route in `data.route` (Plan → Vaste lasten / Today) |
| 14 | RTL / Arabic | Settings → Taal → العربية | Layout mirrors, amounts/dates/IBAN stay LTR, tab bar order mirrors, FAB stays centred |
| 15 | Open bank app | Payday banner → Open ABN AMRO | ABN AMRO app opens via its URL scheme, or the App Store page if not installed |

- [ ] **Step 2: Notification cap on device**

With the preview build, temporarily set `EXPO_PUBLIC_NOTIF_STRESS=1` (read in `Scheduler.ts` under `__DEV__` only) to inject the 90-candidate synthetic week from Task 2, run a sync, then read `getAllScheduledNotificationsAsync()` in Diagnostics → Expected: 56. Remove the flag usage is not needed; it is dev-only.

- [ ] **Step 3: iCloud container path**

In Diagnostics → Log, after a backup, confirm the logged path contains `Mobile Documents/iCloud~nl~kompas~app/Documents/`. If the write failed and the destination fell back to `share`, implement the small native module named in Task 3 (`FileManager.url(forUbiquityContainerIdentifier:)` via an Expo Module) before continuing; record the outcome in `docs/DECISIONS.md`.

- [ ] **Step 4: Regression on the other platforms**

Run: `npm test && npm run typecheck && npm run drift` and, with `npm run web` running, `npx playwright test -c tools/design-sync/playwright.config.ts` → Expected: all green (61 × 3 visual tests pass; Phase 10 changed no screen layout). Install the Android APK once more and open Today.

- [ ] **Step 5: Commit**

```powershell
git add docs/ios-checklist.md docs/DECISIONS.md src
git commit -m "Phase 10: iOS checklist results"
```

---

## Phase exit checklist (phone spec §17 Phase 10 acceptance)

- A TestFlight build is installed on the owner's iPhone from the internal group.
- `docs/ios-checklist.md` records a pass for all 15 items of the §28.3 table above, with the build number.
- The notification planner never schedules more than 56: `npx jest src/app/notifications` green and the on-device count in Diagnostics ≤ 56 under the 90-candidate stress week.
- `npm run drift` reports `platform checks confined to src/platform/`; `docs/ios-adapters.md` lists every adapter with its iOS implementation.
- iCloud backup written on one device and restored on another (or after reinstall); secrets re-entered afterwards as designed.
- `npm test`, `npm run typecheck`, the full Playwright visual run and the Android APK smoke all green.
- `docs/DECISIONS.md` holds the Apple team id, ASC app id, TestFlight group name, build expiry date and the iCloud path outcome.

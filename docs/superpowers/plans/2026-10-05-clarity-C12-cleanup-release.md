# Clarity C12: Clean-up and release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After C1 to C11, remove every route, screen, component, hook, prototype frame and string that nothing reaches any more, prove it with tests that fail on a new orphan and ban every removed name; have the whole app reviewed by lens and fix or rule on every finding; then build review build #3 through EAS and smoke-test it.

**Architecture:** Clean-up is test-driven. Four small tools under `tools/` compute what is unreachable (routes from `app/`, files from the import graph, prototype frames from the prototype's own links, implementation words from `design/strings.json`); each has a Jest test with an allowlist that must end empty. A data module, `tools/removed.ts`, lists what the spec removed or merged; its test fails while any of it still exists or is still referenced outside the redirect table. The review runs five Sonnet reviewers, one per lens, whose findings go into one ledger that the orchestrator verifies, fixes test-first and closes. The release is the EAS preview profile already in `eas.json`.

**Tech Stack:** Node 22 scripts and Jest (`jest-expo`), the existing design-sync tools, expo-router file routes, EAS CLI (`npx eas-cli`), adb and the `kompas-p8` AVD.

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` section "Sub-projects and order" (C12), success criteria ("One side menu of unique links (owner, 10 Oct 2026). Every screen belongs to exactly one of the five areas, the Inbox, the Assistant or Settings, and every old route redirects to its new home"; "No implementation word appears on a screen"), section 1 ("Removed: Server, Telegram, What-if, Weekly review, and the Nibud profile screen"; the routes and redirects), section 2 (names, and the two known bugs), Testing. CLAUDE.md "Code review before a merge" (several Sonnet reviewers by lens, the Opus orchestrator verifies).

## Rulings

- Ruling: **the removal list is derived, not typed from memory** — C3 writes the full old-to-new route table and keeps a redirect for every old route. `tools/removed.ts` imports that table (Preflight P2 names the module) and adds only what the spec lists beyond routes (Server, Telegram, What-if, Weekly review, the Nibud profile sheet, the side menu). Cost if wrong: one import path.
- Ruling: **file-level and route-level, not export-level** — the dead-code tools find files and routes nothing imports or links, and prototype frames nothing opens. An unused export inside a used file stays (finding those needs a type-aware tool and a new dependency). Cost if wrong: some dead exports remain; the clean-code lens may list them.
- Ruling: **redirect stubs are the only old files allowed to stay** — a file under `app/` that is a `<Redirect>` of at most 15 lines is a redirect, not an orphan; it must appear in the redirect table. Cost if wrong: none.
- Ruling: **the implementation words are checked in English and Dutch** — the spec bans cycle, commitment, candidate, provision, liability, alias, coverage, carrier, CAMT, PSD2 and PEM on screens "except inside the one setup step that needs them". The check reads the EN and NL values of `design/strings.json` against an allowlist of string ids that is reviewed by the orchestrator. Arabic is not scanned (its words differ and the EN and NL scan finds the same ids). Cost if wrong: add AR words later.
- Ruling: **review build #3 is the third build the owner reviews** — builds #1 and #2 are `C:\Work\kompas-builds\kompas-0.2.0-review-build-1.apk` and `-2.apk`. If a build after C0 and C1 has already taken a number, use the next free number in the file name and keep "review build" in the title. Cost if wrong: a file name.
- Ruling: **an EAS-signed APK does not install over a debug-signed one** — the earlier builds were debug-signed locally; EAS signs with its own key, so Android refuses an update and the owner must uninstall first. The release task says so before the install and requires a Backup first (Settings, Backup) or an `adb` data pull on the AVD. Cost if wrong: a lost test dataset on the owner's phone; mitigated by the backup step.
- Ruling: **no new dependency** — knip, depcheck or similar would find dead exports, but a dependency for one task is more than the tools below cost to keep. Cost if wrong: see the first ruling.

## Global Constraints

- "One side menu of unique links (owner, 10 Oct 2026; it replaces the approved 'no side menu'). Every screen belongs to exactly one of the five areas, the Inbox, the Assistant or Settings, and every old route redirects to its new home."
- "Every removed or moved route keeps a redirect (expo-router `Redirect`), so notification payloads, stored alert routes, deep links and the share links keep working. Alert routes stored in the DB are rewritten by a migration only where a redirect is impossible."
- "No implementation word appears on a screen: cycle, commitment, candidate, provision, liability, alias, coverage, carrier, CAMT, PSD2 and PEM are allowed only inside the one setup step that needs them, with a plain explanation."
- "Two known bugs are fixed on the way: 'Reserveringen' versus 'Potjes' (both become Fixed cost / Savings), and the Dutch 'beslis nu' inside an English notification."
- `tools/design-sync/tests/routes.json` entries for removed frames leave the file and their reference images are deleted (auto-record spec decision 3); the drift check requires every prototype screen to be listed.
- Never hand-edit `theme/`, `i18n/`, `design/`; delete a string by deleting its prototype source and regenerating.
- Never delete data migrations or the migration entries of removed tables' history; a removed table is dropped by a new migration, never by editing an old one.
- Never log tokens, keys, cookies, header values, mail bodies or receipt raw text; review briefs and the findings ledger contain no real personal data.
- Gates per plan (last task): `npx tsc --noEmit`, check-drift, the routes check, `npm test -- --ci`, the visual suite on a static export, and an emulator pass on `kompas-p8`.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A redirect that loops or lands on a screen that redirects back** (an old route whose new home is itself an old route). Test in Task 1 follows every redirect to a real screen in at most one hop.
2. **A deleted file that a lazy `require` or a stored string still names** (sheets are loaded by `require('./X')` in `src/components/sheets/index.ts`; alert routes are stored in the database). The dead-file tool reads `require` and `import()`; Task 2 checks stored alert routes against the redirect table.
3. **A removed screen's strings reused elsewhere.** Deleting a prototype frame must not remove a string another frame still uses; the generator keeps shared strings, Task 4 proves it by the drift check and the visual suite.
4. **A false orphan: a route reached only by the system** (OAuth callbacks, share-file opens, invite links, notification taps). The allowlist names each with its reason; an entry without a reason fails the test.
5. **The EAS build that cannot be installed over the owner's data** (signature) and the build that ships without its config (keys are not in the repo). Task 9 checks both before the owner is asked to install.

---

## Preflight

- [ ] **P1: Baseline.** `git status` clean on the integration branch with C1 to C11 merged; `npx tsc --noEmit`, `npm test -- --ci`, `node tools/design-sync/check-drift.mjs`, `npm run visual:static` plus the Playwright suite all green. Record any pre-existing red.
- [ ] **P2: Find C3's redirect table.** `grep -rn "Redirect" app | head -20` and `grep -rln "REDIRECTS\|redirects" src app tools | head`. Note the module and its export (a map from old route to new route). If C3 stored it only as stub files, build the map in Task 1 from the stubs (the test below reads both).
- [ ] **P3: Find the area roots.** `sed -n 1,80p "app/(tabs)/_layout.tsx"` lists the tabs; the routes of the five areas, Inbox, Assistant and Settings go into `ENTRY_ROUTES` in Task 1.
- [ ] **P4: Next build number.** `ls C:\Work\kompas-builds` and take the next free number for the APK name in Task 9.

---

### Task 1: The route reachability tool and its test

**Files:**
- Create: `tools/reach.ts`
- Create: `src/__tests__/routeReach.test.ts`

**Interfaces:**
- Consumes: the `app/` tree (expo-router file routes), all `.ts` and `.tsx` under `src` and `app` excluding tests, test helpers and demo data, `config/*.json`, and C3's redirect table (P2).
- Produces (all exported from `tools/reach.ts`):
  - `ROOT: string`; `walk(dir: string, accept: (rel: string) => boolean, out?: string[]): string[]` (repo-relative, forward slashes, skipping `node_modules`, `.git`, `dist`, `.expo`, `android`, `ios`, `.jest-cache`)
  - `routeOfAppFile(rel: string): string | null` — `'app/(tabs)/plan/fixed/[id].tsx'` gives `'/plan/fixed/[id]'`; `index` gives its folder; groups `(x)` vanish; `_layout` and `+…` files give `null`
  - `routeRefs(src: string): string[]` — route-looking string literals (`'/plan/fixed'`, `` `/plan/fixed/${id}` `` as `'/plan/fixed/[param]'`), query strings dropped
  - `routeMatches(route: string, ref: string): boolean` — segment by segment; `[x]` in either side matches any one segment
  - `isRedirectStub(text: string): boolean` — contains `<Redirect` and has at most 15 lines
  - `ENTRY_ROUTES: readonly string[]`, `SYSTEM_ROUTES: Record<string, string>` (route to the reason the system reaches it)

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/routeReach.test.ts
import fs from 'node:fs';
import path from 'node:path';
import { ENTRY_ROUTES, ROOT, SYSTEM_ROUTES, isRedirectStub, routeMatches, routeOfAppFile, routeRefs, walk } from '../../tools/reach';

describe('the helpers', () => {
  test('a file path becomes its route', () => {
    expect(routeOfAppFile('app/(tabs)/plan/fixed/[id].tsx')).toBe('/plan/fixed/[id]');
    expect(routeOfAppFile('app/(tabs)/plan/index.tsx')).toBe('/plan');
    expect(routeOfAppFile('app/(tabs)/index.tsx')).toBe('/');
    expect(routeOfAppFile('app/_layout.tsx')).toBeNull();
    expect(routeOfAppFile('app/+native-intent.tsx')).toBeNull();
    expect(routeOfAppFile('src/x.tsx')).toBeNull();
  });
  test('string literals that are routes are found, with params normalised and queries dropped', () => {
    const src = "router.push('/plan/fixed'); router.replace(`/plan/fixed/${id}?x=1`); const a = 'not/a/route'; const b = '/';";
    expect(routeRefs(src)).toEqual(['/plan/fixed', '/plan/fixed/[param]']);
  });
  test('a bracket segment matches any one segment on either side', () => {
    expect(routeMatches('/plan/fixed/[id]', '/plan/fixed/[param]')).toBe(true);
    expect(routeMatches('/plan/fixed/[id]', '/plan/fixed/7')).toBe(true);
    expect(routeMatches('/plan/fixed', '/plan/fixed/7')).toBe(false);
    expect(routeMatches('/plan/fixed/[id]', '/plan/goals/[param]')).toBe(false);
  });
  test('only a short Redirect file is a redirect stub', () => {
    expect(isRedirectStub("import { Redirect } from 'expo-router';\nexport default () => <Redirect href=\"/agenda\" />;\n")).toBe(true);
    expect(isRedirectStub('<Redirect />\n'.repeat(20))).toBe(false);
    expect(isRedirectStub('export default () => null;')).toBe(false);
  });
});

const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('the app', () => {
  const files = walk(ROOT, (r) => r.startsWith('app/'));
  const routes = files.flatMap((f) => { const r = routeOfAppFile(f); return r ? [{ file: f, route: r }] : []; });
  const sources = walk(ROOT, (r) => /^(src|app)\/.*\.tsx?$/.test(r) && !/(__tests__|\.test\.|\.spec\.|\/test-utils\/|\/data\/demo\/)/.test(r))
    .map((f) => ({ f, refs: routeRefs(read(f)) }));
  const configRefs = walk(ROOT, (r) => /^config\/.*\.json$/.test(r)).flatMap((f) => routeRefs(read(f).replace(/"([^"]*:)(\/[^"]*)"/g, '"$2"')));

  test('every system route names its reason, and exists', () => {
    for (const [route, why] of Object.entries(SYSTEM_ROUTES)) {
      expect(why.length).toBeGreaterThan(10);
      expect(routes.some((r) => r.route === route)).toBe(true);
    }
  });

  test('every route is an area root, linked from somewhere, a redirect stub, or reached by the system', () => {
    const orphans = routes.filter(({ file, route }) => {
      if (ENTRY_ROUTES.includes(route) || route in SYSTEM_ROUTES) return false;
      if (isRedirectStub(read(file))) return false;
      return !sources.some((s) => s.f !== file && s.refs.some((ref) => routeMatches(route, ref))) && !configRefs.some((ref) => routeMatches(route, ref));
    });
    expect(orphans.map((o) => `${o.route}  (${o.file})`)).toEqual([]);
  });

  test('a redirect stub lands on a real screen in one hop', () => {
    const real = new Set(routes.filter((r) => !isRedirectStub(read(r.file))).map((r) => r.route));
    const bad: string[] = [];
    for (const { file, route } of routes) {
      const text = read(file);
      if (!isRedirectStub(text)) continue;
      const target = /<Redirect[^>]*href=\{?["'`]([^"'`]+)["'`]/.exec(text)?.[1]?.split('?')[0];
      if (!target || ![...real].some((r) => routeMatches(r, target))) bad.push(`${route} -> ${target ?? '(none)'}`);
    }
    expect(bad).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/__tests__/routeReach.test.ts`
Expected: FAIL with "Cannot find module '../../tools/reach'".

- [ ] **Step 3: Write the tool**

```ts
// tools/reach.ts
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['node_modules', '.git', 'dist', '.expo', 'android', 'ios', '.jest-cache']);

export function walk(dir: string, accept: (rel: string) => boolean, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, accept, out);
    else { const rel = path.relative(ROOT, abs).split(path.sep).join('/'); if (accept(rel)) out.push(rel); }
  }
  return out;
}

export function routeOfAppFile(rel: string): string | null {
  if (!rel.startsWith('app/') || !/\.(tsx|ts)$/.test(rel)) return null;
  const base = path.posix.basename(rel).replace(/\.(tsx|ts)$/, '');
  if (base === '_layout' || base.startsWith('+')) return null;
  const parts = rel.slice(4).replace(/\.(tsx|ts)$/, '').split('/').filter((p) => !(p.startsWith('(') && p.endsWith(')')));
  if (parts[parts.length - 1] === 'index') parts.pop();
  return '/' + parts.join('/');
}

const SEG = String.raw`(?:[\w\-.%]+|\[[\w.]+\]|\$\{[^}]*\})`;
const REF = new RegExp(String.raw`(['"` + '`' + String.raw`])(\/(?:[a-z][\w\-.]*|\[[\w.]+\]|\$\{[^}]*\})(?:\/${SEG})*)(?:\?[^'"` + '`' + String.raw`]*)?\1`, 'g');

export function routeRefs(src: string): string[] {
  return [...src.matchAll(REF)].map((m) => m[2].replace(/\$\{[^}]*\}/g, '[param]'));
}

const isParam = (s: string) => /^\[.+\]$/.test(s);
export function routeMatches(route: string, ref: string): boolean {
  const a = route.split('/').filter(Boolean), b = ref.split('/').filter(Boolean);
  return a.length === b.length && a.every((s, i) => s === b[i] || isParam(s) || isParam(b[i]));
}

export const isRedirectStub = (text: string): boolean => /<Redirect\b/.test(text) && text.trimEnd().split('\n').length <= 15;

/** The roots of the five areas, the Inbox, the Assistant and Settings (C3's tab bar and header). Fill from `app/(tabs)/_layout.tsx` (Preflight P3). */
export const ENTRY_ROUTES: readonly string[] = ['/', '/money', '/plan', '/agenda', '/shopping', '/inbox', '/assistant', '/settings'];

/** Routes only the system opens, each with the reason (a native intent, an OAuth redirect, a notification tap). A reason of ten characters or fewer fails the test. */
export const SYSTEM_ROUTES: Record<string, string> = {
  '/share-open': 'a .kompas file opened with Kompas arrives through app/+native-intent.tsx',
  '/join-link': 'a kompas://join link arrives through app/+native-intent.tsx (C8)',
  '/auth/mail-callback': 'the mail provider redirects the browser back to the app (config/mail.json redirectUri)',
  '/auth/share-callback': 'the shared-folder sign-in redirects back to the app (config/sharing.json redirectUri)',
  '/bank/callback': 'the bank consent page redirects back to the app (kompas://bank/callback)',
};
```

Check the exact `app/` files these system routes resolve to (`ls app app/auth app/bank`); a route in `SYSTEM_ROUTES` that does not exist fails the first test, which is the intent.

- [ ] **Step 4: Run the test and read the orphans**

Run: `npx jest src/__tests__/routeReach.test.ts`
Expected: the helper tests PASS; the "every route is an area root, linked…" test lists the orphans after C1 to C11 (on a clean integration branch it may already be empty). Do not fix them in this task: copy the list into the commit body. If the redirect-hop test fails, fix the stub's target (Task 2 owns deletions, but a wrong redirect target is a bug fixed here with a one-line edit and the failing line as its test).

- [ ] **Step 5: Commit**

```bash
git add tools/reach.ts src/__tests__/routeReach.test.ts
git commit -m "Clean-up: a test that fails on a route nothing links to" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: What the spec removed stays removed

**Files:**
- Create: `tools/removed.ts`, `src/__tests__/removedReferences.test.ts`
- Delete: every file the test names that still exists, with its own tests, hooks, components and string-only helpers, in this task's Step 4 loop

**Interfaces:**
- Consumes: C3's redirect table (P2) as `REDIRECTS: Record<string, string>` (old route to new route; adapt the import), `walk`, `routeOfAppFile`, `isRedirectStub` (Task 1).
- Produces (exported from `tools/removed.ts`):
  - `REMOVED_FILES: readonly string[]` — repo-relative paths that must not exist
  - `REMOVED_IDENTIFIERS: readonly { name: RegExp; why: string }[]` — identifiers that must appear in no non-test source outside `ALLOWED_PATHS`
  - `ALLOWED_PATHS: readonly string[]` — the redirect table module and `tools/removed.ts` itself
  - the test also derives, from `REDIRECTS`, that no old route has a non-stub file and that no non-test source other than the table names an old route as a navigation target.

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/removedReferences.test.ts
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, isRedirectStub, routeMatches, routeOfAppFile, routeRefs, walk } from '../../tools/reach';
import { ALLOWED_PATHS, REMOVED_FILES, REMOVED_IDENTIFIERS } from '../../tools/removed';
import { REDIRECTS } from '@/navigation/redirects'; // C3's table (Preflight P2): adapt this path and name

const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sources = () => walk(ROOT, (r) => /^(src|app)\/.*\.tsx?$/.test(r) && !/(__tests__|\.test\.|\.spec\.|\/test-utils\/)/.test(r));

test('no removed file exists any more', () => {
  expect(REMOVED_FILES.filter((f) => fs.existsSync(path.join(ROOT, f)))).toEqual([]);
});

test('no removed screen, hook, setting or word is named by any source outside the redirect table', () => {
  const hits: string[] = [];
  for (const f of sources()) {
    if (ALLOWED_PATHS.includes(f)) continue;
    const lines = read(f).split('\n');
    lines.forEach((line, i) => { for (const r of REMOVED_IDENTIFIERS) if (r.name.test(line)) hits.push(`${f}:${i + 1}  ${r.why}`); });
  }
  expect(hits).toEqual([]);
});

test('an old route is a redirect stub or gone, never a screen, and nothing but the table navigates to it', () => {
  const files = walk(ROOT, (r) => r.startsWith('app/'));
  const stub = new Map(files.flatMap((f) => { const r = routeOfAppFile(f); return r ? [[r, isRedirectStub(read(f))] as const] : []; }));
  const screens: string[] = [];
  for (const old of Object.keys(REDIRECTS)) for (const [route, isStub] of stub) if (routeMatches(route, old) && !isStub) screens.push(`${old} is still a screen (${route})`);
  expect(screens).toEqual([]);
  const linkers: string[] = [];
  for (const f of sources()) {
    if (ALLOWED_PATHS.includes(f) || (stub.size && files.includes(f) && isRedirectStub(read(f)))) continue;
    for (const ref of routeRefs(read(f))) for (const old of Object.keys(REDIRECTS)) if (!stubOrAreaRoot(old) && routeMatches(old, ref)) linkers.push(`${f} -> ${ref}`);
  }
  expect(linkers).toEqual([]);
});

// An old route that is also a live route (the redirect table maps a path to itself only when C3 reused it): not a removed name.
function stubOrAreaRoot(old: string): boolean { return REDIRECTS[old] === old; }

test('every redirect points somewhere that is not itself redirected', () => {
  const twice = Object.entries(REDIRECTS).filter(([, to]) => to in REDIRECTS && REDIRECTS[to] !== to).map(([from, to]) => `${from} -> ${to} -> ${REDIRECTS[to]}`);
  expect(twice).toEqual([]);
});

test('stored alert routes in rules still land: every route a rule can store is live or in the table', () => {
  const live = walk(ROOT, (r) => r.startsWith('app/')).flatMap((f) => { const r = routeOfAppFile(f); return r ? [r] : []; });
  const rules = read('src/services/alerts/rules.ts') + read('src/services/alerts/tasks.ts') + read('src/data/repos/payLater.ts');
  const dead = routeRefs(rules).filter((ref) => !live.some((r) => routeMatches(r, ref)) && !Object.keys(REDIRECTS).some((o) => routeMatches(o, ref)));
  expect(dead).toEqual([]);
});
```

`tools/removed.ts`:

```ts
// What the Clarity spec removed or merged. A path or word here must be gone from the source; the test file says where each may still be named.
export const REMOVED_FILES: readonly string[] = [
  // Settings: Server and Telegram (spec section 1, "Removed")
  'src/screens/settings/Server.tsx', 'src/screens/settings/Telegram.tsx', 'app/(tabs)/settings/server.tsx', 'app/(tabs)/settings/telegram.tsx',
  // Weekly review: replaced by the weekly look-ahead (C9)
  'src/screens/WeeklyReview.tsx', 'app/review.tsx',
  // What-if: folded into Can I afford it? (C7)
  'src/screens/PlanWhatIf.tsx', 'src/hooks/useWhatIf.ts', 'src/components/WhatIfResult.tsx',
  // The Nibud profile screen (the sheet): Nibud remains only as the first budget suggestion (C6)
  'src/components/sheets/NibudProfile.tsx',
  // The side menu's collapsing (C3; the menu itself stays as unique links, owner 10 Oct 2026)
  'src/hooks/useDrawerGroups.ts', 'src/state/drawerGroups.ts', 'src/components/BrandBar.tsx',
  // Merged screens (auto-record, C1, C4, C5, C6): confirm queue, contracts, provisions, to-do list, goals, insights pieces
  'src/screens/PlanConfirm.tsx', 'src/screens/PlanContracts.tsx', 'src/screens/PlanProvisions.tsx', 'src/screens/Todo.tsx', 'app/(tabs)/todo.tsx',
  'src/screens/PlanGoals.tsx', 'src/screens/InsightsLeaks.tsx', 'src/screens/InsightsMovers.tsx', 'src/screens/InsightsCompare.tsx',
];

export const REMOVED_IDENTIFIERS: readonly { name: RegExp; why: string }[] = [
  { name: /\bTelegram\b|telegram\.(?:token|chat)|settings\/telegram/, why: 'Telegram is removed' },
  { name: /\bsettings\/server\b|\bServerScreen\b|server\.(?:url|token)/, why: 'the Server screen is removed' },
  { name: /\bWeeklyReview\b|['"`]\/review['"`]|\breview\.completedWeek\b|\buseCompleteReview\b/, why: 'the weekly review is replaced by the look-ahead' },
  { name: /\bPlanWhatIf\b|\buseWhatIf\b|['"`]\/plan\/what-if/, why: 'what-if is folded into Can I afford it?' },
  { name: /\bNibudProfile\b|['"`]nibud-profile['"`]/, why: 'the Nibud profile screen is removed' },
  { name: /\buseDrawerGroups\b|\bGROUP_DEFAULT_OPEN\b|\bBrandBar\b/, why: 'the side menu does not collapse; the brand bar is gone' },
  { name: /\bPlanConfirm\b|\bconfirmAllSure\b|['"`]\/plan\/confirm['"`]/, why: 'there is no confirm queue (auto-record)' },
  { name: /\bPlanProvisions\b|\bPlanContracts\b/, why: 'provisions and contracts are fixed costs' },
];

export const ALLOWED_PATHS: readonly string[] = ['tools/removed.ts', 'src/navigation/redirects.ts'];
```

(Adjust the file lists to what P1 shows exists. A name in `REMOVED_FILES` that never existed after C1 to C7 is fine: the test passes trivially for it. A name whose purpose changed instead of vanishing, for example `PlanGoals.tsx` if C6 kept the file for Savings, must be taken out of the list in the commit that says why. The same holds for an identifier whose code C6 legitimately kept: `confirmAllSure` is listed because auto-record removed it.)

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/__tests__/removedReferences.test.ts`
Expected: FAIL listing the files that still exist and the references that remain (on a branch where C1 to C7 left leftovers); if it already passes, that is the result: record it in the commit message and continue.

- [ ] **Step 3: Delete in a loop until the test is green**

For each listed file: `git rm <file>`; then `npx tsc --noEmit` lists every importer that broke; remove or rewrite that importer (a dead branch, an unused prop, a sheet-registry line in `src/components/sheets/index.ts`, a `SheetId` in `src/state/overlay.ts`, an overlay route-guard entry in `src/components/OverlayRouteGuard.tsx`); delete the file's own tests (`__tests__/<name>.test.tsx`). Repeat until `npx tsc --noEmit` and the test are both clean. Settings keys of removed features (`telegram.*`, `server.*`, `review.completedWeek`, `notifications.kinds.review`) are removed from the code that reads them; a one-time migration that deletes those rows from `settings` goes in `NNNN_remove_dead_settings.sql` (`DELETE FROM settings WHERE key LIKE 'telegram.%' OR key LIKE 'server.%' OR key = 'review.completedWeek';`) with its entry in `migrations.js` (`npx jest --clearCache`, then `npx drizzle-kit generate --name verify_noop` creates nothing). Alert kinds of removed features stay in `AlertKind` (stored rows), their rules return `[]`.

- [ ] **Step 4: Run the whole suite for what the deletions touched**

Run: `npx tsc --noEmit && npx jest src/__tests__ src/screens src/hooks src/components src/services src/navigation`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A tools src app
git commit -m "Clean-up: delete what the spec removed and ban every reference to it" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Files nothing imports

**Files:**
- Create: `tools/deadFiles.ts`, `src/__tests__/deadFiles.test.ts`
- Delete: every dead file the test finds, with its tests, in the loop of Step 4

**Interfaces:**
- Consumes: `walk`, `ROOT` (Task 1); `tsconfig.json` `paths` (`@/*`, `@theme`, `@i18n/*`).
- Produces (from `tools/deadFiles.ts`):
  - `importsOf(text: string): string[]` — module specifiers from `from '…'`, `import('…')`, `require('…')` and `export … from '…'`
  - `resolveImport(fromRel: string, spec: string, files: ReadonlySet<string>): string | null` — resolves `@/`, `@theme`, `@i18n/`, relative paths, `.ts`/`.tsx`/`.js`/`.json`, `/index.*`, and platform variants (`x.web.ts`, `x.native.ts`, `x.ios.ts`, `x.android.ts` count as `x`)
  - `deadFiles(): string[]` — non-test, non-generated files under `src/` with no importer among non-test files and not an entry; `app/**`, `src/**/*.gen.ts`, `src/**/__tests__/**`, `src/test-utils/**` are entries or exempt
  - `ALLOWED_DEAD: Record<string, string>` (file to reason; must end empty)

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/deadFiles.test.ts
import { ALLOWED_DEAD, deadFiles, importsOf, resolveImport } from '../../tools/deadFiles';

test('imports are found in every spelling', () => {
  const src = "import a from './a'; import { b } from '@/lib/b'; export * from './c'; const d = require('../d'); const e = () => import('./e'); const x = 'from y';";
  expect(importsOf(src).sort()).toEqual(['../d', './a', './c', './e', '@/lib/b']);
});

test('specifiers resolve through the alias, index files and platform variants', () => {
  const files = new Set(['src/lib/b.ts', 'src/components/sheets/index.ts', 'src/sharing/carriers/wifi/native.ts', 'src/sharing/carriers/wifi/native.web.ts', 'src/x/Y.tsx']);
  expect(resolveImport('src/a.ts', '@/lib/b', files)).toBe('src/lib/b.ts');
  expect(resolveImport('src/a.ts', './components/sheets', files)).toBe('src/components/sheets/index.ts');
  expect(resolveImport('src/sharing/carriers/wifi/index.ts', './native', files)).toBe('src/sharing/carriers/wifi/native.ts');
  expect(resolveImport('src/a.ts', './x/Y', files)).toBe('src/x/Y.tsx');
  expect(resolveImport('src/a.ts', 'react', files)).toBeNull();
});

test('a platform variant is used when its base is', () => {
  const dead = deadFiles();
  expect(dead.filter((f) => /\.(web|native|ios|android)\.tsx?$/.test(f) && !dead.includes(f.replace(/\.(web|native|ios|android)(\.tsx?)$/, '$2')))).toEqual([]);
});

test('no file under src/ is imported by nothing (an allowed exception names its reason)', () => {
  for (const [f, why] of Object.entries(ALLOWED_DEAD)) expect(why.length).toBeGreaterThan(10);
  expect(deadFiles().filter((f) => !(f in ALLOWED_DEAD))).toEqual([]);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/__tests__/deadFiles.test.ts`
Expected: FAIL with "Cannot find module '../../tools/deadFiles'".

- [ ] **Step 3: Write the tool**

```ts
// tools/deadFiles.ts
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, walk } from './reach';

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bexport\s+\*\s+from\s*)(['"])([^'"\n]+)\1/g;
export const importsOf = (text: string): string[] => [...text.matchAll(IMPORT)].map((m) => m[2]);

const ALIAS: [RegExp, string][] = [[/^@\//, 'src/'], [/^@theme$/, 'theme/tokens'], [/^@i18n\//, 'i18n/']];
const EXT = ['.ts', '.tsx', '.js', '.jsx', '.json'];
const PLATFORM = /\.(web|native|ios|android)(\.[tj]sx?)$/;
const strip = (f: string) => f.replace(PLATFORM, '$2');

export function resolveImport(fromRel: string, spec: string, files: ReadonlySet<string>): string | null {
  let base: string | null = null;
  for (const [re, to] of ALIAS) if (re.test(spec)) { base = spec.replace(re, to); break; }
  if (base == null && spec.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  if (base == null) return null;
  const tries = [base, ...EXT.map((e) => base + e), ...EXT.map((e) => `${base}/index${e}`)];
  for (const t of tries) { if (files.has(t)) return strip(t); }
  // a base that only exists as a platform variant (native.web.ts for './native') still resolves to the shared name
  for (const f of files) if (strip(f) === strip(base) || EXT.some((e) => strip(f) === strip(base + e)) || EXT.some((e) => strip(f) === strip(`${base}/index${e}`))) return strip(f);
  return null;
}

/** Why a file under src/ may have no importer. Ends empty. */
export const ALLOWED_DEAD: Record<string, string> = {};

export function deadFiles(): string[] {
  const all = walk(ROOT, (r) => /^(src|app|theme|i18n)\/.*\.(tsx?|jsx?|json)$/.test(r));
  const set = new Set(all);
  const isTest = (f: string) => /(__tests__|\.test\.|\.spec\.|\/test-utils\/)/.test(f);
  const used = new Set<string>();
  for (const f of all) {
    if (isTest(f) || !/\.(tsx?|jsx?)$/.test(f)) continue;
    for (const spec of importsOf(fs.readFileSync(path.join(ROOT, f), 'utf8'))) {
      const r = resolveImport(f, spec, set);
      if (r) used.add(strip(r));
    }
  }
  return all.filter((f) => f.startsWith('src/') && /\.tsx?$/.test(f) && !isTest(f) && !/\.gen\.ts$/.test(f) && !used.has(strip(f))).sort();
}
```

(Config files read by tools and not imported, such as `src/**/*.json` data, are not in the `.tsx?` filter; JSON imported by code still marks nothing dead. Entries: only `app/**` routes are exempt because the filter starts at `src/`; anything under `src/` that `app/` imports is marked used by the walk above since `app` files are scanned as importers.)

- [ ] **Step 4: Run, then delete to a fixed point**

Run: `npx jest src/__tests__/deadFiles.test.ts`
Expected: the helper tests PASS; the last test lists dead files. Delete in rounds: `git rm` each listed file and its test (`src/**/__tests__/<name>.test.ts[x]`), run `npx tsc --noEmit` (fix anything that broke), run the test again (deleting a file can orphan its imports), and repeat until the list is empty. A file the list shows that is in fact needed (loaded by a string the tool cannot see, for example `require(\`./${name}\`)` or a native module entry) goes into `ALLOWED_DEAD` with the line that loads it as the reason; at the end `ALLOWED_DEAD` must be empty or each remaining entry reviewed by the orchestrator.

- [ ] **Step 5: Run the suites and commit**

Run: `npx tsc --noEmit && npm test -- --ci`
Expected: green.

```bash
git add -A tools src
git commit -m "Clean-up: delete files nothing imports, with a test that fails on the next one" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Prototype frames nothing opens, and their strings and references

**Files:**
- Create: `tools/design-sync/prototype-reach.mjs`, `src/__tests__/prototypeReach.test.ts`
- Modify: `prototype/parts/*.html` (delete orphan frames), `tools/design-sync/tests/routes.json` (remove their entries), `design/reference/**` (delete their images through the tool below, never by hand-editing generated JSON)
- Regenerated: `design/`, `i18n/`, `theme/`

**Interfaces:**
- Consumes: `prototype/parts/*.html`; frame ids `s-…` (screens), `sh-…` (sheets), `dlg-…` (dialogs) as in `id="…"` attributes.
- Produces: `prototypeOrphans(parts: Record<string, string>, roots: readonly string[]): string[]` exported from `tools/design-sync/prototype-reach.mjs` — a frame is reached when its id appears quoted (`'id'`, `"id"`) or as `#id` anywhere other than its own `id="id"` attribute, or when it is a root, or when a prefix of it (dropping trailing `-word` segments, at least two segments kept) is reached (a state variant of a reached frame); the test reads the real parts with `ROOTS` from the same file.

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/prototypeReach.test.ts
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error a plain .mjs tool
import { ROOTS, prototypeOrphans } from '../../tools/design-sync/prototype-reach.mjs';

test('a frame is reached by a link, a root or its base frame', () => {
  const parts = {
    a: `<section id="s-today"></section><section id="s-today-setup"></section><section id="s-plan-fixed"></section><section id="s-plan-fixed-empty"></section>
        <section id="s-old-thing"></section><div id="sh-gone"></div><div id="sh-live"></div><button onclick="openSheet('sh-live')"></button>
        <button onclick="go('s-plan-fixed')"></button>`,
  };
  expect(prototypeOrphans(parts, ['s-today'])).toEqual(['s-old-thing', 'sh-gone']);
});

test('the real prototype has no orphan frame', () => {
  const dir = path.join(__dirname, '..', '..', 'prototype', 'parts');
  const parts = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.html')).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
  expect(prototypeOrphans(parts, ROOTS)).toEqual([]);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/__tests__/prototypeReach.test.ts`
Expected: FAIL with "Cannot find module '../../tools/design-sync/prototype-reach.mjs'".

- [ ] **Step 3: Write the tool**

```js
// tools/design-sync/prototype-reach.mjs
// Frames (screens, sheets, dialogs) of the prototype that nothing opens. Used by src/__tests__/prototypeReach.test.ts and runnable on its own:
//   node tools/design-sync/prototype-reach.mjs   -> prints the orphans, exits 1 when there are any
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The area roots, the Inbox, the Assistant and Settings: opened by the tab bar and the header, not by a link in a frame (C2's ids; adjust to design/screens.json). */
export const ROOTS = ['s-today', 's-money', 's-plan', 's-agenda', 's-shopping', 's-inbox', 's-assistant', 's-settings'];

const DEF = /\bid="((?:s|sh|dlg)-[\w-]+)"/g;

export function prototypeOrphans(parts, roots = ROOTS) {
  const text = Object.values(parts).join('\n');
  const ids = [...new Set([...text.matchAll(DEF)].map((m) => m[1]))];
  const withoutDefs = text.replace(DEF, '');
  const direct = new Set(ids.filter((id) => roots.includes(id) || new RegExp(`['"#]${id}['"\\s)]`).test(withoutDefs)));
  const reached = (id) => {
    if (direct.has(id)) return true;
    const segs = id.split('-');
    for (let n = segs.length - 1; n >= 2; n--) if (direct.has(segs.slice(0, n).join('-'))) return true;
    return false;
  };
  return ids.filter((id) => !reached(id)).sort();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../prototype/parts');
  const parts = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.html')).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
  const orphans = prototypeOrphans(parts);
  console.log(orphans.length ? `Orphan frames:\n  ${orphans.join('\n  ')}` : 'No orphan frames.');
  process.exit(orphans.length ? 1 : 0);
}
```

(The sheet and dialog opener spellings in the prototype are `openSheet('sh-x')` and `openDialog('dlg-x')`; the pattern matches any quoted use of the id, which covers `go`, `openSheet`, `openDialog`, `data-` attributes and `href="#id"`.)

- [ ] **Step 4: Run, delete the orphan frames, regenerate**

Run: `node tools/design-sync/prototype-reach.mjs`
Expected: lists orphan frames (those of the removed screens: weekly review, Telegram, Server, what-if, contracts, provisions, confirm, old to-do list). For each: delete its `<section>` or `<div>` from its part file; remove every `NL`/`AR` entry that only that frame used only if the generator says it is unused (do not hand-delete shared strings: `node tools/design-sync/gen-strings.mjs --check` and the next step tell). Then:
- `python prototype/build.py`
- `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`
- remove the deleted ids from `tools/design-sync/tests/routes.json`; delete the matching reference images: `git rm design/reference/*/<id>.png design/reference/*-dark/<id>.png` for each id.
- `node tools/design-sync/check-drift.mjs`
Expected after the loop: `node tools/design-sync/prototype-reach.mjs` prints "No orphan frames."; drift clean; the generated `design/strings.json` no longer has the removed screens' strings; strings that another frame uses are still there.

- [ ] **Step 5: Run the visual suite and commit**

Run: `npm run visual:static` (leave it running); in another terminal `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts`
Expected: all pass (no test points at a deleted id; if one does, its `routes.json` entry should have gone too).

```bash
git add -A prototype tools design i18n theme src/__tests__
git commit -m "Clean-up: delete prototype frames nothing opens, with their routes, references and strings" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: No implementation word on a screen, and the two known bugs

**Files:**
- Create: `src/__tests__/screenWords.test.ts`
- Modify: `prototype/parts/*.html` and `prototype/parts/10-extra-i18n.html` (rename the offenders at the source), regenerate

**Interfaces:**
- Consumes: `design/strings.json` (`{ [id]: { en, nl, ar? } }`).
- Produces: `ALLOWED_WORDS: Record<string, string>` in the test (string id to reason; every entry belongs to the one setup step that needs it); the test fails on any other id whose EN or NL value contains an implementation word, on "Reserveringen" or "Potjes" or "potje" in any value, and on "beslis nu" in an English value.

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/screenWords.test.ts
import fs from 'node:fs';
import path from 'node:path';

type Strings = Record<string, { en: string; nl?: string; ar?: string }>;
const strings: Strings = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'design', 'strings.json'), 'utf8'));

// Implementation words (spec: success criteria). EN and NL.
const EN = /\b(cycles?|commitments?|candidates?|provisions?|liabilit(?:y|ies)|aliases|alias|coverage|carriers?|CAMT(?:\.\d+)?|PSD2|PEM)\b/i;
const NL = /\b(cyclus|cycli|commitments?|kandidaten?|kandidaat|voorzieningen|voorziening|verplichtingen|verplichting|dekking|aliassen|alias)\b/i;

// Allowed only inside the one setup step that needs them, with a plain explanation next to them (bank connection and statement import).
// Each entry: the string id and why it may keep its word. Reviewed by the orchestrator; an empty reason fails.
export const ALLOWED_WORDS: Record<string, string> = {};

test('every allowed id exists, names a reason, and really contains a word', () => {
  for (const [id, why] of Object.entries(ALLOWED_WORDS)) {
    expect(strings[id]).toBeDefined();
    expect(why.length).toBeGreaterThan(15);
    expect(EN.test(strings[id].en) || NL.test(strings[id].nl ?? '')).toBe(true);
  }
});

test('no screen string carries an implementation word outside the allowed setup step', () => {
  const hits = Object.entries(strings).filter(([id, v]) => !(id in ALLOWED_WORDS) && (EN.test(v.en) || NL.test(v.nl ?? ''))).map(([id, v]) => `${id}: ${v.en}`);
  expect(hits).toEqual([]);
});

test('the two known bugs stay fixed: one name for Fixed cost and Savings, and no Dutch inside English text', () => {
  const old = Object.entries(strings).filter(([, v]) => /reserveringen|potjes?\b/i.test(`${v.en} ${v.nl ?? ''}`)).map(([id]) => id);
  expect(old).toEqual([]);
  const mixed = Object.entries(strings).filter(([, v]) => /beslis nu/i.test(v.en)).map(([id]) => id);
  expect(mixed).toEqual([]);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/__tests__/screenWords.test.ts`
Expected: FAIL listing offenders (on a branch where C2 and C3 renamed everything the list may be short; whatever it lists is the work).

- [ ] **Step 3: Fix at the source**

For each listed id: find its English text in the prototype (`grep -rn "<the English>" prototype/parts`), then either (a) rename it with the table in spec section 2 (for example "Commitment" becomes "Fixed cost", "Cycle" becomes "Period", "Liability" becomes "Outstanding"), editing the English in the frame and its `NL`/`AR` entries at the anchors in `prototype/parts/10-extra-i18n.html`; or (b) when the string belongs to the one bank-or-import setup step that explains CAMT, PSD2 or PEM, add its id to `ALLOWED_WORDS` with a reason that names the step ("bank connection step: the plain sentence next to PSD2 explains it"). Keep the number of allowed ids small; a word in a normal sentence is a rename, not an exception. "Reserveringen" and "Potjes" become "Vaste last" (Fixed cost) or "Sparen" (Savings) by meaning, and a notification string containing "beslis nu" in English is rewritten in English ("Decide now") with its Dutch partner `NL` entry "Beslis nu".

- [ ] **Step 4: Regenerate and run**

Run: `python prototype/build.py && node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs && node tools/design-sync/check-drift.mjs`
Expected: clean.
Run: `npx jest src/__tests__/screenWords.test.ts src/i18n`
Expected: PASS.
Run the visual suite (static export, then Playwright as in Task 4 step 5), updating the reference images only for frames whose text changed (`tools/design-sync/README.md` documents the update flag) and reviewing each changed image in EN, NL and AR.
Expected: all pass with the new references.

- [ ] **Step 5: Commit**

```bash
git add -A prototype design i18n theme tools src
git commit -m "Clean-up: no implementation word on a screen, and the two naming bugs closed" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Docs follow the clean-up

**Files:**
- Modify: `docs/STATUS.md`, `docs/superpowers/plans/README.md`, `kompas-ui-spec.md` (sections of removed screens), `docs/DECISIONS.md` (one entry), `README.md` only if it names removed screens
- Test: `src/__tests__/docsRemoved.test.ts`

**Interfaces:**
- Consumes: `REMOVED_FILES`, `REMOVED_IDENTIFIERS` (Task 2).
- Produces: a test that fails when `kompas-ui-spec.md` or `README.md` still presents a removed screen as live; the plans index lists C0 to C12.

- [ ] **Step 1: Write the failing test**

```ts
import fs from 'node:fs';
import path from 'node:path';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');

test('the UI spec marks every removed screen as removed instead of describing it as live', () => {
  const spec = read('kompas-ui-spec.md');
  for (const name of ['Weekly review', 'Telegram', 'Server', 'What-if', 'Nibud profile']) {
    const sections = spec.split(/\n(?=#{2,4} )/).filter((s) => new RegExp(`^#{2,4} .*${name}`, 'i').test(s));
    for (const s of sections) expect(s).toMatch(/Removed \(Clarity C12\)/);
  }
});

test('the plans index lists the Clarity plans', () => {
  const idx = read('docs/superpowers/plans/README.md');
  for (const c of ['C8', 'C9', 'C10', 'C12']) expect(idx).toContain(`clarity-${c}-`);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npx jest src/__tests__/docsRemoved.test.ts`
Expected: FAIL (the sections do not say "Removed" and the index has no Clarity rows).

- [ ] **Step 3: Edit the docs**
  1. `kompas-ui-spec.md`: under each removed screen's `§5.x` heading keep the heading (numbers are never reused) and replace the body by one line: `Removed (Clarity C12): <where it went, from the redirect table>.` Shared definitions stay.
  2. `docs/superpowers/plans/README.md`: add a section "Clarity (5 Oct 2026)" with one row per plan file `2026-10-05-clarity-C8-sharing-in-flow.md`, `…C9-ai-every-input.md`, `…C10-alerts-status.md`, `…C12-cleanup-release.md` (and the C2 to C7, C11 plan files that exist in the folder), with the order and "Done when" from the spec table.
  3. `docs/STATUS.md`: a dated block "After Clarity C1 to C12" listing merged sub-projects, the tests added in this plan (route reach, dead files, removed references, prototype reach, screen words), the open items for the owner (two real phones for sharing; `wifi.enabled`), and review build #3's file and result (filled in Task 9).
  4. `docs/DECISIONS.md`: one entry "Clarity clean-up rules": the three reach tests are gates, an allowlist entry needs a reason, no export-level tooling.
- [ ] **Step 4: Run the test**

Run: `npx jest src/__tests__/docsRemoved.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add kompas-ui-spec.md docs src/__tests__/docsRemoved.test.ts README.md
git commit -m "Docs: removed screens marked removed, the plans index and STATUS after Clarity" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: The whole-app review, by lens

**Files:**
- Create (outside the repo, untracked): `C:\Work\Kompas\.superpowers\sdd\clarity-review\brief-common.md`, `lens-correctness.md`, `lens-security-performance.md`, `lens-ui-parity.md`, `lens-e2e-navigation.md`, `lens-clean-architecture.md`, `findings.md`
- No product code in this task.

**Interfaces:**
- Consumes: the integration branch with Tasks 1 to 6 merged and green.
- Produces: `findings.md` with one row per finding: `id | lens | severity (critical, high, medium, low) | file:line | what is wrong | expected fix | status (open, fixed, ruled) | commit or ruling`. The orchestrator is the only writer of `status`.

- [ ] **Step 1: Write the common brief** (`brief-common.md`):

```markdown
# Whole-app review, Kompas Clarity (C1 to C12 merged)

You review; you do not fix. Report only what you can show: file:line, what is wrong, why it matters, the expected fix. No praise, no summary of what is fine.

Read first: docs/superpowers/specs/2026-10-05-clarity-design.md, AGENTS.md, CLAUDE.md, docs/STATUS.md, the plans in docs/superpowers/plans/ named 2026-10-05-clarity-C*.md.
Work in the worktree you are given. Run nothing that writes to the repo (no commits, no generated-file regeneration). You may run tests, tsc, the drift check and the static visual export.

Severity: critical = loses or leaks money data, or crashes on start; high = a wrong figure, a broken flow, a leak of a secret into a log, a dead end; medium = a wrong edge case, a slow screen, a missing language; low = naming, duplication, comments.
Never copy real personal data, tokens, IBANs, mail bodies or receipt text into your report.

Output: a markdown table with the columns id, severity, file:line, what is wrong, expected fix. Use ids of the form <lens>-<number>. At most 40 rows; the worst first.
```

- [ ] **Step 2: Write the five lens briefs** (each starts with "Read brief-common.md, then:").
  1. `lens-correctness.md`: "Lens: correctness. Scope: src/engine, src/data/repos, src/services (sync, alerts, messages), src/pipeline, src/sharing, src/integrations/mail. Hunt: edge cases (empty database, one transaction, a cycle with no payday), races (two syncs, a double tap, share sync against a local edit), Amsterdam time versus UTC across a day boundary and DST (`*.tz.test` shows the pattern), nulls and NaN in money maths, integer cents (any float), idempotency of every writer (run it twice), delete tombstones (a deleted item must never come back), your-share maths (shares add up to the amount, removed members), the Left to spend terms (income, fixed due, instalments, set aside, spent) against the explain sheet, redirects that loop."
  2. `lens-security-performance.md`: "Lens: security and performance. Security: authz and tenant isolation (a shared record may carry only the SHAREABLE_FIELDS; try to make a forbidden field leave the phone), input validation of every parsed external input (QR, invite link, share file, mail extraction, bank answers, deep links, notification payload routes: can a stored or incoming route open an unintended screen or run an action), secrets and logging (grep every log call for tokens, cookies, header values, receipt raw text, mail bodies, pairing codes, invite payloads; storage key strings byte-identical), what each AI feature sends (privacy.ts against the real prompts: no mail body, raw receipt text, IBAN, withheld names), the Assistant's write tools (confirm required, no money movement), backups. Performance (AGENTS section 7): N+1 loops, unindexed scans (the perf allowlist), unbounded reads, per-render work in lists, bundle weight (`node tools/bundle-check.mjs`), anything awaiting the network on the start path or on a tap; run `npm test -- --ci` perf suites and the cold-start budget on the emulator."
  3. `lens-ui-parity.md`: "Lens: UI and mockup parity. For every id in design/screens.json compare design/reference/<lang>/<id>.png with the running app (static export, `?lang=en|nl|ar`, `?demo=1`, light and dark) and with prototype/kompas.html. List differences in layout, spacing, tokens, copy, RTL mirroring (amounts, dates, IBANs and the logo never mirror), empty states with one button, destructive actions in a Dialog, one name per idea (the table in the spec), no implementation word, 48 dp touch targets, contrast. The Playwright suite being green does not end this: it only compares pixels above a threshold; read the frames."
  4. `lens-e2e-navigation.md`: "Lens: end to end and navigation. Walk the flows on the AVD kompas-p8 (and kompas-sa and kompas-sb for sharing): first run and setup; scan a receipt; cash payment by quick entry; Agenda add, edit, done, alert; Money period picker and filters; Plan, Left to spend explain, Due list, Can I afford it?; Shopping list shared between two phones; pair by QR, link and (if enabled) code; Settle up; Inbox answers; every old route and deep link through the redirect table (`adb shell am start -a android.intent.action.VIEW -d <uri>`), notification taps, stored alert routes; back always returns to the previous screen (the nav-back spec); hardware back; language switch; dark mode; rotate. Also read the Playwright specs under tools/design-sync/tests and list the routes and redirects they do not cover."
  5. `lens-clean-architecture.md`: "Lens: clean code and architecture. Naming, duplication (two functions doing one thing), dead code and comments that lie (run `npx jest src/__tests__/deadFiles.test.ts src/__tests__/routeReach.test.ts src/__tests__/removedReferences.test.ts src/__tests__/prototypeReach.test.ts src/__tests__/screenWords.test.ts`: all must pass; then look for dead exports by hand in the 20 largest files), module boundaries (AGENTS section 6: feature code talks to interfaces only; repos import nothing above them; the boundary tests), one source of truth (a figure computed in two places; two copies of a rule; strings outside the prototype), needless abstraction, files that grew past what one reader can hold, TODO or FIXME or `ponytail:` markers."

- [ ] **Step 3: Dispatch.** The orchestrator starts the five reviewers in parallel as separate Sonnet agents (`model: "sonnet"` on every call), each with its lens file and the worktree path, and collects their tables into `findings.md` with `status: open`. Expected: five tables, at most 40 rows each.
- [ ] **Step 4: Verify every row yourself.** For each row the orchestrator reads the code at `file:line`, reproduces it where it can (a failing test, a run, a screenshot), and marks it `fixed-needed`, `ruled` (with the reason: not a defect, by design, out of scope with the spec line) or `false` (with the evidence). Reviewers are wrong sometimes; "the reviewer said so" is not a ruling. Expected: no row without a verdict.
- [ ] **Step 5: Commit nothing from this task** (the ledger is untracked); record the counts by severity in the next task's commit message.

---

### Task 8: Fix every finding, test first

**Files:**
- Modify: whatever each finding names; one commit per finding or per tight group
- Test: each finding's own failing test

**Interfaces:**
- Consumes: `findings.md` rows with verdict `fixed-needed`.
- Produces: every critical and high row `fixed` or `ruled` with a reason; every medium row `fixed` or `ruled`; low rows `fixed` when they cost under ten minutes, else `ruled: later` with a line in `docs/STATUS.md` "Known".

- [ ] **Step 1: Take the rows in severity order.** For a row, write the failing test first at the lowest layer that shows it (a repo test, a rule test, a component test, a Playwright step for a navigation fault). Run it and see it fail with the reviewer's symptom. Example shape for a correctness finding "the Due list counts an instalment twice":

```ts
test('an instalment due in the period is counted once in Left to spend', async () => {
  // arrange the world from the finding, using the harness the neighbouring test uses
  expect(q.safeCents).toBe(/* the figure by hand */);
});
```

- [ ] **Step 2: Run it to see it fail.** Run: `npx jest <that test file> -t "<the name>"`. Expected: FAIL with the symptom in the finding.
- [ ] **Step 3: Fix it minimally** in the file the finding names; no refactor beyond it.
- [ ] **Step 4: Run it, then the area's suite.** Run: `npx tsc --noEmit && npx jest <area folder>`. Expected: PASS. A UI fix follows the prototype-first recipe: edit `prototype/parts`, `python prototype/build.py`, regenerate with the three design-sync commands, update `routes.json`, build the screen, refresh references with the Playwright suite, run `node tools/design-sync/check-drift.mjs`.
- [ ] **Step 5: Commit** one finding per commit, the id in the message, and set its ledger status to `fixed` with the commit.

```bash
git add -A
git commit -m "Review <finding id>: <what was wrong>" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: Delta review.** Re-run only the lens of each critical or high finding on the files the fixes changed (a short Sonnet pass with the same lens brief and `git diff <base>..HEAD` as scope). Expected: no new critical or high row; repeat Tasks 7 steps 3 to 4 and this task for any that appear.

---

### Task 9: Gates, then review build #3 through EAS

**Files:**
- Modify: `app.json` (`version` bump if the owner wants one; `appVersionSource: remote` in `eas.json` already advances the Android version code), `docs/STATUS.md` (the build's line)
- No product code.

**Interfaces:**
- Consumes: the integration branch with Tasks 1 to 8 merged and every gate green.
- Produces: a build URL, `C:\Work\kompas-builds\kompas-<version>-review-build-3.apk` (the number from Preflight P4), and a smoke-test record.

- [ ] **Step 1: Full gates on the final commit.**
  - `npx tsc --noEmit` — Expected: no errors.
  - `node tools/design-sync/check-drift.mjs` — Expected: complete.
  - `npm test -- --ci` — Expected: green (main run, time-zone pass, perf pass); name any flake and re-run it alone.
  - `npm run visual:static`, then `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts` — Expected: all pass in EN, NL, AR (light and dark where the suite has them).
  - `npx drizzle-kit generate --name verify_noop` — Expected: creates no file.
  - Emulator pass on `kompas-p8` (dev client, Metro on :8081 with `NODE_OPTIONS=--max-old-space-size=8192`): each of the five areas opens; the + sheet opens; Inbox and Assistant open from the header; Settings from the profile icon; one old deep link redirects; status bar not clipped. Screenshots into the PR.
- [ ] **Step 2: Check what the build will and will not contain.**
  - `git status` clean; `git log -1 --format=%H` noted for the record.
  - `npx eas-cli whoami` — Expected: the owner's Expo account (if not logged in, stop: the owner runs `npx eas-cli login`).
  - `grep -rn "clientId\|apiKey" config/*.json` — the OAuth client ids the build needs (Gmail, Microsoft, Drive) are the owner's; empty ones mean those features show "not configured" in the build; note which in the record. No secret is committed; the TypeSafe key and bank keys live in the phone's secure store, never in the build.
  - `cat eas.json` shows profile `preview`: `distribution: internal`, `buildType: apk`.
- [ ] **Step 3: Start the build.**

Run: `npx eas-cli build -p android --profile preview --non-interactive --no-wait`
Expected: prints a build URL (`https://expo.dev/accounts/<owner>/projects/kompas/builds/<id>`) and exits at once. Copy the URL and the id into `docs/STATUS.md` under "Review build #3". If it fails with a credentials prompt in non-interactive mode, stop and ask the owner to run `npx eas-cli credentials` once; do not create credentials silently. If the build queue or the free quota is unavailable, the local recipe of review builds #1 and #2 (prebuild, space-free SDK junction, JDK 25 native-access flag, `./gradlew assembleRelease -x lint -PreactNativeArchitectures=arm64-v8a,x86_64`) is the fallback and the file name keeps its number.
- [ ] **Step 4: Wait and fetch.** Poll without a sleep loop in the foreground: `npx eas-cli build:view <id> --json` until `status` is `FINISHED` (a few minutes to about 30). Then download the artifact: `curl -L -o "C:\Work\kompas-builds\kompas-<version>-review-build-3.apk" "<artifacts.buildUrl from the json>"`. Expected: an APK of about the size of build #2.
- [ ] **Step 5: Install and smoke-test on the AVD, with the signature warning in mind.** EAS signs with its own key; review builds #1 and #2 were debug-signed, so `adb install -r` over them fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. On `kompas-p8` that holds the owner's bank setup: first make a backup (Settings, Backup, "Back up now") and note the file; then `adb -s emulator-5554 uninstall <package>` and `adb -s emulator-5554 install "C:\Work\kompas-builds\kompas-<version>-review-build-3.apk"`; restore from the backup. Never uninstall on the owner's real phone without the owner saying so; on the AVD only. Smoke list (each a pass or fail with a screenshot): cold start under 2 s (`adb shell am start -W`); first screen is Today; the bank syncs; scan a receipt from the gallery fixture; quick cash entry; the Agenda shows an item and its alert; the balance line with no household shows nothing; Settings, Assistant shows the privacy rows; an old deep link redirects; the app survives a force-stop and a restart with data intact.
- [ ] **Step 6: Record and commit.** Add to `docs/STATUS.md`: build URL, APK path, commit hash, the smoke results, what the build lacks (empty OAuth client ids) and the line "Installing needs an uninstall first (signature) after builds #1 and #2".

```bash
git add docs/STATUS.md app.json
git commit -m "Review build #3: built through EAS, smoke-tested on kompas-p8" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 7: Hand over to the owner** with the APK path, the build URL, the findings counts by severity and verdict (from `findings.md`), the list of `ruled: later` lows, and what is still the owner's: the two real phones for sharing and the `wifi.enabled` switch, and the AI key live check from C9.

---

## Self-review (written after the plan)

- **Spec coverage:** delete routes, screens, strings and code nothing reaches (Tasks 1 to 5: routes, removed names, dead files, prototype frames and their strings, implementation words) with a test that bans references to them (Task 2 and the three reach tests); a whole-app review with Sonnet reviewers by lens (Tasks 7 and 8, five lenses incl. correctness, security and performance, UI parity, e2e, clean code and architecture, the orchestrator verifying); review build #3 via EAS with the exact command (Task 9, step 3). Success criteria "every old route redirects" and "no implementation word" are pinned by Tasks 1, 2 and 5; the spec's two known bugs by Task 5; auto-record's "removed frames leave routes.json, references deleted" by Task 4; the Testing section's "back-nav Playwright spec extended to the new routes and redirects" is handed to the e2e lens (Task 7) and fixed in Task 8 if it finds a gap.
- **Placeholders:** none; the places that depend on what C2 to C7 produced (the redirect module's path, the area route names, the exact removed files that still exist) are Preflight steps with the command that finds them and what to do for each outcome, and the tests are written so a name that is already gone passes trivially.
- **Type consistency:** `walk`, `routeOfAppFile`, `routeRefs`, `routeMatches`, `isRedirectStub`, `ENTRY_ROUTES`, `SYSTEM_ROUTES`, `REMOVED_FILES`, `REMOVED_IDENTIFIERS`, `ALLOWED_PATHS`, `importsOf`, `resolveImport`, `deadFiles`, `ALLOWED_DEAD`, `prototypeOrphans`, `ROOTS`, `ALLOWED_WORDS` are spelled the same in every task that uses them.
- **Review Focus:** 1 (redirect loops) is pinned by Task 1's one-hop test and Task 2's no-double-redirect test; 2 (lazy requires, stored routes) by Task 3's tool and Task 2's stored-alert-route test; 3 (shared strings) by Task 4 steps 4 and 5; 4 (false orphans) by `SYSTEM_ROUTES` with required reasons; 5 (signature and missing config) by Task 9 steps 2 and 5.

# Task 17 fix 2: cold old links

Root cause: on a cold load the (legacy) stub mounted first and was then redirected. Its `?state=` query was read by React Navigation as navigation state (`route.params.state`), which crashed `getRehydratedState`. The stub also stayed in history under the redirect, so back re-entered it.
The controller's lead was right in direction, but `_layout.tsx` is too late for web: expo-router captures `window.location` when its ExpoRoot module loads, before `_layout`. A rewrite there made the URL flip old, new, old, new.

Fix:
- Web: `src/navigation/rewriteLegacyUrl.ts` runs `replaceState(resolveLegacy(...))`. A new root `index.js` imports it before `expo-router/entry`, and `package.json` main is now `index.js`.
- Native: `redirectSystemPath` runs `resolveLegacy` on bare paths and on full `kompas://` links. The share-file branch comes first.
- The stubs stay for in-app pushes. The comment in legacyRoutes.ts is updated. The three `test.fixme` markers and their comments are removed.

Tests:
- `src/navigation/__tests__/nativeIntent.test.ts`: old path, old path with query, kompas:// host form and triple-slash form, new path unchanged, content:// share.
- Jest: 7 suites, 72 tests pass (`TZ=Europe/Berlin npx jest --ci src/navigation`).
- tsc: clean, ignoring zz_real.
- Playwright (nav-structure, redirects, back-nav, on a fresh export at :8090): 69 passed.

import { resolveLegacy } from './legacyRoutes';

// Web: rewrite an old link before expo-router reads the URL (it captures window.location when its ExpoRoot module loads, so this
// runs from index.js, ahead of 'expo-router/entry'). A cold old link is then exactly a cold new link. Left to the (legacy) stub, a
// ?state= query is read as navigation state (React Navigation's route.params.state) and crashes, and the stub stays in the history
// under the redirect. Native does the same in app/+native-intent.tsx. The stubs remain for in-app pushes of old routes.
if (typeof window !== 'undefined' && window.location && window.history) {
  const { pathname, search, hash } = window.location;
  const next = resolveLegacy(pathname + search);
  if (next !== pathname + search) window.history.replaceState(window.history.state, '', next + hash);
}

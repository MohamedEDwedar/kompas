import { Stack } from 'expo-router';

// Shopping list (spec 2026-09-27): the overview and a list's pages, one stack under the tabs (TabBar HIDDEN_ROUTES: Today active).
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}

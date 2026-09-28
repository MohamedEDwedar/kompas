import { Stack } from 'expo-router';

// Winkels (stores spec §3): the list and a store's page, one stack under the tabs (TabBar HIDDEN_ROUTES: Today active).
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}

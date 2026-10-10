import { Stack } from 'expo-router';

// A cold deep link builds [index, target], so back lands on this area's overview instead of falling through to the previous tab.
export const unstable_settings = { initialRouteName: 'index' };

// Agenda (Clarity C3): one stack under its tab; C4 adds the Past list.
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}

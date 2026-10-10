import { Stack } from 'expo-router';

// A cold deep link builds [index, target], so back lands on this area's overview instead of falling through to the previous tab.
export const unstable_settings = { initialRouteName: 'index' };

// Shopping: the lists, products and shops of the Shopping tab, one stack.
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}

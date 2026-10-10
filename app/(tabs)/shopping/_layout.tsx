import { Stack } from 'expo-router';

// Shopping: the lists, products and shops of the Shopping tab, one stack.
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}

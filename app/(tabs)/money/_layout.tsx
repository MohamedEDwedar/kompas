import { Stack } from 'expo-router';

// Money: one stack under its tab.
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}

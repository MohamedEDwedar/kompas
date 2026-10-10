import { Stack } from 'expo-router';

// Agenda (Clarity C3): one stack under its tab; C4 adds the Past list.
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}

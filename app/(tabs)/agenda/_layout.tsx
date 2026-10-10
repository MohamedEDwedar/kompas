import { Stack } from 'expo-router';

// Agenda (Clarity C3): one stack under its tab; Past is the pushed list.
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}

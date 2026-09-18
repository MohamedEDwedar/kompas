import { Tabs } from 'expo-router';
export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="transactions" />
      <Tabs.Screen name="scan" />
      <Tabs.Screen name="plan" />
      <Tabs.Screen name="insights" />
    </Tabs>
  );
}

import { Tabs } from 'expo-router';
import { TabBar } from '@/components/TabBar';

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="transactions" />
      <Tabs.Screen name="scan" options={{ tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="plan" />
      <Tabs.Screen name="insights" />
    </Tabs>
  );
}

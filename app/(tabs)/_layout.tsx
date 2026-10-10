import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { HIDDEN_ROUTES, TabBar } from '@/components/TabBar';
import { PlusFab } from '@/components/PlusFab';

// Five tabs (Clarity C3): Today, Money, Plan, Agenda, Shopping. Inbox, Assistant, Settings and Scan are hidden routes that keep the
// bar mounted and highlight Today (HIDDEN_ROUTES); Scan hides the bar itself. backBehavior "history" and popToTopOnBlur: back is the
// screen before (src/navigation/goBack.ts); an area left for another one comes back at its overview. freezeOnBlur: a hidden tab
// does not re-render on every store or query change until it is shown again (Performance A). The + button is mounted beside the tabs.
export default function TabsLayout() {
  return (
    <View style={styles.fill}>
      <Tabs backBehavior="history" screenOptions={{ headerShown: false, freezeOnBlur: true, popToTopOnBlur: true }} tabBar={(props) => <TabBar {...props} />}>
        <Tabs.Screen name="index" />
        <Tabs.Screen name="money" />
        <Tabs.Screen name="plan" />
        <Tabs.Screen name="agenda" />
        <Tabs.Screen name="shopping" />
        {Object.keys(HIDDEN_ROUTES).map((name) => (
          <Tabs.Screen key={name} name={name} options={{ href: null, ...(name === 'scan' ? { tabBarStyle: { display: 'none' } } : {}) }} />
        ))}
      </Tabs>
      <PlusFab />
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });

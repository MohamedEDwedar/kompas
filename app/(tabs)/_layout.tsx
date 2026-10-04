import { Tabs } from 'expo-router';
import { HIDDEN_ROUTES, TabBar } from '@/components/TabBar';

// Inbox, Chat, ReceiptDetail and PurchaseDetail (TransactionDetail-PendingPurchase) are pushed screens
// with their own back header, not tabs — but their prototype screens are plain `class="screen"` (tab bar
// shown, data-tab="today"/"transactions"), not `no-tabs` like Weekly review or Scan. Registering them
// here with `href: null` keeps them inside this Tabs navigator (so the bar stays mounted under them)
// without giving them a tab button of their own; `(tabs)` is a route group, so their URLs are unchanged
// (`/inbox`, `/chat`, `/receipts/:id`, `/purchases/:id`) — task-11 fix-round-1 controller ruling.
// The hidden routes and the tab each one shows active come from HIDDEN_ROUTES (TabBar.tsx). Settings (D3
// ruling 7) is one of them: a hidden nested Stack with Today active; only settings/receipts/login/[source]
// (the WebView login, `no-tabs` in the prototype) hides the bar itself, dynamically.
// backBehavior "history": the default (firstRoute) sent back from a hidden area to Today instead of the screen before it.
// popToTopOnBlur: an area left for another one comes back at its overview, never on a stale detail; back to where a
// screen was opened from is src/navigation/goBack.ts's job (the area's first screen remembers its origin).
// Performance A: every tab stays mounted once visited; `freezeOnBlur` (react-native-screens' Freeze) keeps a hidden tab
// from re-rendering on every store or query change until it is shown again.
export default function TabsLayout() {
  return (
    <Tabs backBehavior="history" screenOptions={{ headerShown: false, freezeOnBlur: true, popToTopOnBlur: true }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="transactions" />
      <Tabs.Screen name="scan" options={{ tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="plan" />
      <Tabs.Screen name="insights" />
      {Object.keys(HIDDEN_ROUTES).map((name) => <Tabs.Screen key={name} name={name} options={{ href: null }} />)}
    </Tabs>
  );
}

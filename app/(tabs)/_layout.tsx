import { Tabs } from 'expo-router';
import { TabBar } from '@/components/TabBar';

// Inbox, Chat, ReceiptDetail and PurchaseDetail (TransactionDetail-PendingPurchase) are pushed screens
// with their own back header, not tabs — but their prototype screens are plain `class="screen"` (tab bar
// shown, data-tab="today"/"transactions"), not `no-tabs` like Weekly review or Scan. Registering them
// here with `href: null` keeps them inside this Tabs navigator (so the bar stays mounted under them)
// without giving them a tab button of their own; `(tabs)` is a route group, so their URLs are unchanged
// (`/inbox`, `/chat`, `/receipts/:id`, `/purchases/:id`) — task-11 fix-round-1 controller ruling.
// TabBar.tsx maps each hidden route to the tab that should show active for it.
export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="transactions" />
      <Tabs.Screen name="scan" options={{ tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="plan" />
      <Tabs.Screen name="insights" />
      <Tabs.Screen name="inbox" options={{ href: null }} />
      <Tabs.Screen name="chat" options={{ href: null }} />
      <Tabs.Screen name="receipts/[id]" options={{ href: null }} />
      <Tabs.Screen name="purchases/[id]" options={{ href: null }} />
      {/* Settings (D3 ruling 7): a hidden nested Stack, Today active for it (TabBar.tsx's
          ACTIVE_TAB_OVERRIDE) — not scan's "hide for the whole subtree" pattern, since most settings
          screens keep the bar; only settings/receipts/login/[source] (the WebView login, `no-tabs` in
          the prototype) hides it itself, dynamically, the way that screen's own file comments. */}
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}

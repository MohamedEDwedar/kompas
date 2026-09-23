import { useEffect } from 'react';
import { useNavigation, useLocalSearchParams } from 'expo-router';
import { WebViewLogin } from '@/screens/settings/WebViewLogin';

export default function Screen() {
  const { source } = useLocalSearchParams<{ source: string }>();
  // Screen/WebViewLogin is `no-tabs` in the prototype (prototype/parts/4-insights-settings.html:191),
  // unlike every other settings screen (D3 ruling 7). `settings` is ONE Stack (app/(tabs)/settings/_layout.tsx
  // covers every settings/* route, this one included), so `useNavigation()` here already returns that
  // Stack's own navigation object — its `getParent()` is the Tabs navigator directly (verified against
  // the actual runtime nav state; a second `getParent()` overshoots to the root Stack above `(tabs)` and
  // does nothing). Setting `tabBarStyle` there, on mount/unmount, hides the bar for just this screen
  // instead of scan's "whole nested stack" trick (a static option on the Tabs.Screen) — TabBar.tsx reads
  // it off `descriptors[activeRoute].options.tabBarStyle`, the same field scan sets.
  const navigation = useNavigation();
  useEffect(() => {
    const tabs = navigation.getParent();
    tabs?.setOptions({ tabBarStyle: { display: 'none' } });
    return () => { tabs?.setOptions({ tabBarStyle: undefined }); };
  }, [navigation]);
  return <WebViewLogin source={source} />;
}

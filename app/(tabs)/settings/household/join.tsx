import { useEffect } from 'react';
import { useNavigation } from 'expo-router';
import { SharingJoin } from '@/screens/settings/SharingJoin';

// Screen/SharingJoin is `no-tabs` in the prototype: hide the tab bar for this screen only (same as the store login,
// settings/sources/shops/login/[source].tsx — `settings` is one Stack whose parent is the Tabs navigator).
export default function Screen() {
  const navigation = useNavigation();
  useEffect(() => {
    const tabs = navigation.getParent();
    tabs?.setOptions({ tabBarStyle: { display: 'none' } });
    return () => { tabs?.setOptions({ tabBarStyle: undefined }); };
  }, [navigation]);
  return <SharingJoin />;
}

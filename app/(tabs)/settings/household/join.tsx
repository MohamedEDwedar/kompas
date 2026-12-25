import { useCallback } from 'react';
import { useNavigation } from 'expo-router';
import { SharingJoin } from '@/screens/settings/SharingJoin';

// Screen/SharingJoin is `no-tabs` in the prototype: hide the tab bar while the camera is on (same as the store login,
// settings/sources/shops/login/[source].tsx — `settings` is one Stack whose parent is the Tabs navigator). The question about an opened invite has it.
export default function Screen() {
  const navigation = useNavigation();
  const onCamera = useCallback((on: boolean) => { navigation.getParent()?.setOptions({ tabBarStyle: on ? { display: 'none' } : undefined }); }, [navigation]);
  return <SharingJoin onCamera={onCamera} />;
}

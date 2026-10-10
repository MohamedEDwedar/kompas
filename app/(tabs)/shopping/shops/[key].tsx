import { useLocalSearchParams } from 'expo-router';
import { StoreDetail } from '@/screens/StoreDetail';

// Winkels (stores spec §3.2): one store; the key is any key of the store (the detail resolves its alias).
export default function Screen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  return <StoreDetail storeKey={key} />;
}

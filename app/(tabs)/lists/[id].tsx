import { useLocalSearchParams } from 'expo-router';
import { ListDetail } from '@/screens/ListDetail';

// Boodschappenlijst: one list. The demo's `weekboodschappen` (and any non-number) shows the demo list.
export default function Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ListDetail id={id} />;
}

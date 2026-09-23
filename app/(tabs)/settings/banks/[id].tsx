import { useLocalSearchParams } from 'expo-router';
import { Bank } from '@/screens/settings/Bank';

export default function Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Bank id={id} />;
}

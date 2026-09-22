import { useLocalSearchParams } from 'expo-router';
import { TransactionDetail } from '@/screens/TransactionDetail';

export default function Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TransactionDetail id={id} />;
}

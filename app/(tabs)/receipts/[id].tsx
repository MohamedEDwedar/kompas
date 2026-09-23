import { useLocalSearchParams } from 'expo-router';
import { ReceiptDetail } from '@/screens/ReceiptDetail';

export default function Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReceiptDetail id={id} />;
}

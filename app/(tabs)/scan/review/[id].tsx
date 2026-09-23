import { useLocalSearchParams } from 'expo-router';
import { ReceiptReview } from '@/screens/ReceiptReview';

export default function Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReceiptReview id={id} />;
}

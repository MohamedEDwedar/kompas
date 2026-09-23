import { useLocalSearchParams } from 'expo-router';
import { InsightsProduct } from '@/screens/InsightsProduct';
export default function Screen() {
  const { sub, product } = useLocalSearchParams<{ sub: string; product: string }>();
  return <InsightsProduct sub={sub} product={product} />;
}

import { useLocalSearchParams } from 'expo-router';
import { InsightsSubcategory } from '@/screens/InsightsSubcategory';
export default function Screen() {
  const { sub } = useLocalSearchParams<{ sub: string }>();
  return <InsightsSubcategory sub={sub} />;
}

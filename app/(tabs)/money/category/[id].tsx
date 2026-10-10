import { useLocalSearchParams } from 'expo-router';
import { InsightsCategory } from '@/screens/InsightsCategory';
export default function Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <InsightsCategory categoryKey={id} />;
}

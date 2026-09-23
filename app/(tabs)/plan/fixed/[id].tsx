import { useLocalSearchParams } from 'expo-router';
import { PlanFixedDetail } from '@/screens/PlanFixedDetail';

// 'demo-huur' is routes.json's stable slug for Huur (gen-routes.mjs; fixture.ts commitment id 1) —
// real in-app navigation (PlanFixed's Huur row) passes the same slug, so this is the one place that
// needs to know the mapping.
export default function Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PlanFixedDetail id={id === 'demo-huur' ? 1 : Number(id)} />;
}

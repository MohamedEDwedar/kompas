import { useLocalSearchParams } from 'expo-router';
import { PlanFixedDetail } from '@/screens/PlanFixedDetail';

// 'demo-huur' is routes.json's stable slug for Huur (gen-routes.mjs; fixture.ts commitment id 1), kept
// as an alias for the visual gate; in-app navigation (PlanFixed) pushes the numeric id. Anything else that
// is not a known id (NaN included) reaches PlanFixedDetail's not-found state.
export default function Screen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PlanFixedDetail id={id === 'demo-huur' ? 1 : Number(id)} />;
}

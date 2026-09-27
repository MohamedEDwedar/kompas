import { useLocalSearchParams } from 'expo-router';
import { BankCallback } from '@/screens/settings/BankCallback';

// kompas://bank/callback (Phase 5): the Enable Banking consent's redirect.
export default function Screen() {
  const { code, state, error } = useLocalSearchParams<{ code?: string; state?: string; error?: string }>();
  return <BankCallback code={code} state={state} error={error} />;
}

import { Stack, useGlobalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { sessionFromParams, useSession } from '@/state/session';

export default function RootLayout() {
  const params = useGlobalSearchParams();
  const set = useSession((s) => s.set);
  useEffect(() => { set(sessionFromParams(params as Record<string, string | string[] | undefined>)); }, [params, set]);
  return <Stack screenOptions={{ headerShown: false }} />;
}

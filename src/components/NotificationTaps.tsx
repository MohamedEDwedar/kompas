import { useEffect } from 'react';
import { useRouter, type Href } from 'expo-router';
import { useAcknowledgeAlert } from '@/hooks/useAlertWrites';
import { notifications } from '@/platform/registry';
import { resolveLegacy } from '@/navigation/legacyRoutes';
import { log } from '@/lib/log';

// A tapped Kompas notification opens its screen and marks its inbox row read (Phase 6a Task 7). Rendered inside
// DbGate, so the database is open when a cold-start tap arrives.
export function NotificationTaps() {
  const router = useRouter();
  const { mutate } = useAcknowledgeAlert();
  useEffect(() => notifications().onTap(({ route, alertId }) => {
    if (alertId != null) mutate(alertId, { onError: (e) => log.warn('notification ack failed', String(e)) });
    if (route) router.push(resolveLegacy(route) as Href);
  }), [router, mutate]);
  return null;
}

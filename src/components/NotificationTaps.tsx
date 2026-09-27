import { useEffect } from 'react';
import { useRouter, type Href } from 'expo-router';
import { getDb } from '@/data/db';
import { acknowledge } from '@/data/repos/alerts';
import { notifications } from '@/platform/notifications';
import { log } from '@/lib/log';

// A tapped Kompas notification opens its screen and marks its inbox row read (Phase 6a Task 7). Rendered inside
// DbGate, so the database is open when a cold-start tap arrives.
export function NotificationTaps() {
  const router = useRouter();
  useEffect(() => notifications.onTap(({ route, alertId }) => {
    if (alertId != null) void acknowledge(getDb(), alertId, new Date()).catch((e) => log.warn('notification ack failed', String(e)));
    if (route) router.push(route as Href);
  }), [router]);
  return null;
}

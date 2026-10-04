import type { Net } from './net';

/** The web build has no LAN sockets: no nearby sync there (the carrier is never enabled on web). */
export function nativeNet(): Net {
  throw new Error('same-Wi-Fi sync needs the Android app');
}

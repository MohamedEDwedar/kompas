import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { useSession } from '@/state/session';
import { registry } from '@/sharing/carriers/registry';
import { invalidate } from './queryKeys';

export type NearbyPhase = 'idle' | 'searching' | 'synced' | 'none';
export interface NearbyState { available: boolean; phase: NearbyPhase; changes: number; sync(): void }

/**
 * "Sync now nearby" on Settings → Sharing. Available in the demo (the prototype's frame) and when the Wi-Fi carrier is enabled in
 * config. While the screen is mounted and the app is in the foreground the phone advertises and listens; in the background it stops.
 * What a nearby exchange applies refreshes the same areas the share step does.
 */
export function useNearby(): NearbyState {
  const demo = useSession((s) => s.demo);
  const demoNone = useSession((s) => s.state) === 'error';
  const client = useQueryClient();
  const peer = demo ? null : registry.nearby();
  const [phase, setPhase] = useState<NearbyPhase>('idle');
  const [changes, setChanges] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!peer) return;
    const up = () => { void peer.start(getDb()).catch(() => undefined); };
    if (AppState.currentState !== 'background') up();
    const sub = AppState.addEventListener('change', (st) => (st === 'active' ? up() : peer.stop()));
    const off = registry.onNearbyApplied((areas) => { void invalidate(client, [...areas, 'sharing']); });
    return () => { off(); peer.stop(); sub?.remove(); };
  }, [peer, client]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const sync = useCallback(() => {
    if (phase === 'searching') return;
    setPhase('searching');
    if (demo) { // the prototype's frames: a search that finds Sara, or finds nobody
      timer.current = setTimeout(() => { setChanges(3); setPhase(demoNone ? 'none' : 'synced'); }, 1200);
      return;
    }
    void peer?.syncNow().then(
      (r) => { setChanges(r.sent + r.received); setPhase(r.peers === 0 ? 'none' : 'synced'); },
      () => setPhase('none'),
    );
  }, [phase, demo, demoNone, peer]);

  return { available: demo || peer !== null, phase, changes, sync };
}

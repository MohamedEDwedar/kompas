import { Platform } from 'react-native';
import { fixture, type Fixture } from './fixture';
import { states, type DemoState } from './states';

/*
 * Web SQLite spike outcome (Stage 0 Task 7, recorded in docs/DECISIONS.md):
 * with Cross-Origin-Embedder-Policy/Cross-Origin-Opener-Policy set, `crossOriginIsolated` is true and
 * SharedArrayBuffer exists, but `openDatabaseSync` throws "Sync operation timeout" - expo-sqlite's web build
 * blocks the main thread on Atomics.wait while the worker it waits for needs that same thread. drizzle's
 * expo-sqlite driver is sync-only, so there is no async way around it. Web demo runs therefore read the
 * fixture straight from memory; Android keeps the real database. Read-only: nothing here writes.
 */
export const memoryReposActive = (demo: boolean): boolean => Platform.OS === 'web' && demo;

let cache: { state: DemoState | null; data: Fixture } | null = null;

export function demoRows(state: DemoState | null): Fixture {
  if (!cache || cache.state !== state) cache = { state, data: state ? states[state](fixture) : fixture };
  return cache.data;
}

export function rows<K extends keyof Fixture>(state: DemoState | null, table: K): NonNullable<Fixture[K]> {
  return (demoRows(state)[table] ?? []) as NonNullable<Fixture[K]>;
}

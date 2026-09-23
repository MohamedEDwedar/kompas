import { drizzle } from 'drizzle-orm/sqlite-proxy';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { Asset } from 'expo-asset';
import { useEffect, useState } from 'react';
import initSqlJs, { type Database as SqlJsDatabase, type SqlValue } from 'sql.js';
import migrations from './migrations/migrations';
import * as schema from './schema';
import { useSession } from '@/state/session';

/*
 * Web database. expo-sqlite's web build is synchronous (Atomics.wait on the main thread) and deadlocks under
 * drizzle's sync-only expo driver, so web runs sql.js behind drizzle's proxy driver instead. The type is the
 * same async-flavoured `Db` as src/data/db.ts, so one repository implementation serves both platforms.
 * In-memory: a web demo run seeds itself on every load, which is exactly what the visual harness wants.
 */
export type Db = BaseSQLiteDatabase<'async', unknown, typeof schema>;
export type DbName = 'kompas.db' | 'kompas-demo.db';

const bind = (params: unknown[]): SqlValue[] =>
  params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : (v as SqlValue)));

function proxy(raw: SqlJsDatabase): Db {
  return drizzle(
    async (query, params, method) => {
      if (method === 'run') {
        raw.run(query, bind(params));
        return { rows: [] };
      }
      const stmt = raw.prepare(query);
      try {
        stmt.bind(bind(params));
        const rows: SqlValue[][] = [];
        while (stmt.step()) rows.push(stmt.get());
        // `rows[0]` is undefined when there is no row; drizzle's mapGetResult treats a truthy `[]` as a row, so
        // 'get' must return undefined rather than an empty array.
        return { rows: (method === 'get' ? rows[0] : rows) as unknown as SqlValue[][] };
      } finally {
        stmt.free();
      }
    },
    { schema },
  ) as unknown as Db;
}

const open = new Map<DbName, Db>();
let loading: Promise<void> | undefined;

async function load(name: DbName): Promise<void> {
  // The wasm ships with sql.js and is served by Metro (assetExts includes 'wasm', see metro.config.js).
  const wasm = Asset.fromModule(require('sql.js/dist/sql-wasm.wasm') as number);
  await wasm.downloadAsync();
  const SQL = await initSqlJs({ locateFile: () => wasm.uri });
  const raw = new SQL.Database();
  raw.run('PRAGMA foreign_keys = ON');
  // Apply every migration in journal order, not just the first — a latent bug (only m0000 ever ran on
  // web) that stayed invisible until a second migration existed (task-5-fix1.md ruling R1/R2's schema
  // additions).
  const bundle = migrations.migrations as Record<string, string>;
  for (const entry of migrations.journal.entries) {
    const key = `m${String(entry.idx).padStart(4, '0')}`;
    for (const stmt of bundle[key].split('--> statement-breakpoint')) {
      if (stmt.trim()) raw.run(stmt);
    }
  }
  open.set(name, proxy(raw));
}

export function openDb(name: DbName): Db {
  const db = open.get(name);
  if (!db) throw new Error('web database not ready: render behind useDbReady()');
  return db;
}

export function dbNameFor(demo: boolean): DbName {
  return demo ? 'kompas-demo.db' : 'kompas.db';
}

export function getDb(): Db {
  return openDb(dbNameFor(useSession.getState().demo));
}

/** Mirrors the native hook: ready once sql.js is up and the migration has been applied to this instance. */
export function useDbReady() {
  const demo = useSession((s) => s.demo);
  const name = dbNameFor(demo);
  const [ready, setReady] = useState(() => open.has(name));
  const [error, setError] = useState<Error | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    setError(undefined);
    if (open.has(name)) {
      setReady(true);
      return () => { cancelled = true; };
    }
    setReady(false);
    loading = (loading ?? Promise.resolve()).then(() => (open.has(name) ? undefined : load(name)));
    loading
      .then(() => { if (!cancelled) setReady(true); })
      .catch((e) => {
        loading = undefined; // don't inherit a rejected promise on the next mount; let it retry
        if (!cancelled) setError(e instanceof Error ? e : new Error(String(e)));
      });
    return () => { cancelled = true; };
  }, [name]);
  return { ready, error };
}

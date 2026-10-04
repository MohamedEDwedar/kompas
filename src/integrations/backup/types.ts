import type { ArchiveFile } from './archive';

export interface BackupFile { name: string; ref: string; bytes: number; modifiedAt: number | null }

/** Where encrypted backup files live. The destination is an opaque handle the settings keep (today a folder uri). */
export interface BackupStore {
  /** null = the owner cancelled. */
  pickDestination(): Promise<string | null>;
  list(dest: string): Promise<BackupFile[]>;
  /** Returns the new file's ref. */
  write(dest: string, name: string, bytes: Uint8Array): Promise<string>;
  read(ref: string): Promise<Uint8Array>;
  delete(ref: string): Promise<void>;
}

export interface DatabaseSnapshot {
  serialize(): Promise<Uint8Array>;
  /** A copy of a serialized database with `sql` run on it (the live database is not touched). */
  scrub(bytes: Uint8Array, sql: string[]): Promise<Uint8Array>;
  replace(bytes: Uint8Array): Promise<void>;
}

// ponytail: the ImageStore (adapter conversions 3.9) replaces this.
export interface PhotoVault { readAll(): Promise<ArchiveFile[]>; writeAll(files: ArchiveFile[]): Promise<void> }

export class BackupStoreError extends Error {
  name = 'BackupStoreError';
  constructor(public kind: 'no-destination' | 'unavailable' | 'not-found' | 'failed') { super(`backup store: ${kind}`); }
}

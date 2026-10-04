import { BackupError } from './crypto';

// The backup archive (no tar/zip dependency): a 4-byte little-endian manifest length, the JSON manifest, then
// every file's bytes concatenated in manifest order. `db` is the SQLite database, `receipts/*` the photos.
export interface Manifest {
  version: 1;
  createdAt: string;
  files: { path: string; bytes: number }[];
}
export interface ArchiveFile {
  path: string;
  bytes: Uint8Array;
}

export function pack(files: ArchiveFile[], createdAt: string): Uint8Array {
  const manifest: Manifest = { version: 1, createdAt, files: files.map((f) => ({ path: f.path, bytes: f.bytes.length })) };
  const head = new TextEncoder().encode(JSON.stringify(manifest));
  const out = new Uint8Array(4 + head.length + files.reduce((a, f) => a + f.bytes.length, 0));
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  let at = 4 + head.length;
  for (const f of files) {
    out.set(f.bytes, at);
    at += f.bytes.length;
  }
  return out;
}

export function unpack(blob: Uint8Array): { manifest: Manifest; files: ArchiveFile[] } {
  if (blob.length < 4) throw new BackupError('corrupt');
  const len = new DataView(blob.buffer, blob.byteOffset, blob.byteLength).getUint32(0, true);
  if (4 + len > blob.length) throw new BackupError('corrupt');
  let manifest: Manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(blob.subarray(4, 4 + len))) as Manifest;
  } catch {
    throw new BackupError('corrupt');
  }
  if (manifest?.version !== 1 || !Array.isArray(manifest.files)) throw new BackupError('corrupt');
  let at = 4 + len;
  const files = manifest.files.map((f) => {
    const bytes = blob.slice(at, at + f.bytes);
    if (bytes.length !== f.bytes) throw new BackupError('corrupt');
    at += f.bytes;
    return { path: f.path, bytes };
  });
  return { manifest, files };
}

import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import type { Carrier } from '../types';

// The share file as a two-way carrier. `put` cannot reach the other phone by itself, so it queues: every export writes the queue
// into the file (entryFrame), and opening a file stores its entries in the inbox, which `list` and `get` read. The pairing code
// (join request, welcome, rotated keys) then runs over a file exactly as over a folder. Both lists are settings rows (`share.%`,
// so leaving the household forgets them) holding small pairing messages, never a key in the clear.
const OUT = 'share.file.out';
const IN = 'share.file.in';
const KEEP = 7 * 24 * 3_600_000; // a join or invite message that nobody picked up in a week is stale (an invite lives ten minutes)
const isKey = (name: string) => name.startsWith('pair-key-'); // a rotated key never goes stale: the member needs it however late the file is sent
const MAX_LIST = 24;

export interface Entry { name: string; data: Uint8Array }
export const MAX_ENTRY = 16 * 1024;
const enc = new TextEncoder();

interface Stored { name: string; d: string; at: string }
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

/** The JSON frame of one entry in a `.kompas` file, and of the sender: the member id and the batches that phone has applied (../../syncState.ts). */
export const entryFrame = (name: string, data: Uint8Array): Uint8Array => enc.encode(JSON.stringify({ k: 'e', n: name, d: b64(data) }));
export const fromFrame = (memberId: string, got: readonly string[]): Uint8Array => enc.encode(JSON.stringify({ k: 'from', m: memberId, got }));

// `now` null: no pruning (the inbox is read as the pairing code asks; it is pruned when something is stored).
async function read(db: Db, key: string, now: Date | null): Promise<Stored[]> {
  const rows = (await getSetting<Stored[] | null>(db, key)) ?? [];
  return now ? rows.filter((r) => isKey(r.name) || now.getTime() - Date.parse(r.at) <= KEEP) : rows;
}
const write = (db: Db, key: string, rows: Stored[]) => setSetting(db, key, rows.slice(-MAX_LIST));
// `pair-key-<household>-<member>-<gen>`: a newer generation for the same member supersedes the older entries.
const keyStem = (name: string) => (isKey(name) ? name.replace(/-\d+$/, '-') : null);
const put = (rows: Stored[], name: string, data: Uint8Array, now: Date): Stored[] => {
  const stem = keyStem(name);
  return [...rows.filter((r) => r.name !== name && !(stem && r.name.startsWith(stem) && /^\d+$/.test(r.name.slice(stem.length)))), { name, d: b64(data), at: now.toISOString() }];
};

/** Queued by the carrier's `put`; stays until a week passes, so a file that was not sent can be sent again. */
export async function queueEntry(db: Db, name: string, data: Uint8Array, now: Date): Promise<void> {
  if (data.length > MAX_ENTRY) throw new Error('share: pairing message too big');
  await write(db, OUT, put(await read(db, OUT, now), name, data, now));
}

/** The JSON frames an export writes for the queue. */
export async function queuedFrames(db: Db, now: Date): Promise<Uint8Array[]> {
  return (await read(db, OUT, now)).map((r) => entryFrame(r.name, unb64(r.d)));
}

export async function storeEntries(db: Db, entries: Entry[], now: Date): Promise<void> {
  let rows = await read(db, IN, now);
  for (const e of entries) rows = put(rows, e.name, e.data, now);
  await write(db, IN, rows);
}

/** The carrier the pairing code and `collectKeys` talk to: reads the inbox, writes the queue. */
export function inboxCarrier(open: Db | (() => Db)): Carrier {
  const db = () => (typeof open === 'function' ? open() : open);
  return {
    id: 'file', manual: true,
    async put(name, bytes) { await queueEntry(db(), name, bytes, new Date()); },
    async list(prefix) {
      return (await read(db(), IN, null)).filter((r) => r.name.startsWith(prefix)).map((r) => ({ name: r.name, modified: r.at }));
    },
    async get(name) {
      const r = (await read(db(), IN, null)).find((x) => x.name === name);
      if (!r) throw new Error('not found');
      return unb64(r.d);
    },
    async remove(name) { await write(db(), IN, (await read(db(), IN, null)).filter((r) => r.name !== name)); },
  };
}

import { Directory, File, Paths } from 'expo-file-system';
import type { LogFileFs } from '@/lib/logFile';
import type { LogFiles } from '../types';

// The phone's log files live in documentDirectory/logs/ (phone spec §4.1); expo-file-system stays in this adapter.
const dir = () => new Directory(Paths.document, 'logs');
const file = (name: string) => new File(dir(), name);

const fs: LogFileFs = {
  size: (name) => file(name).size ?? 0,
  append(name, text) {
    const d = dir();
    if (!d.exists) d.create({ intermediates: true });
    const f = file(name);
    if (!f.exists) f.create();
    f.write(text, { append: true });
  },
  move: (from, to) => file(from).rename(to),
  remove: (name) => file(name).delete(),
  exists: (name) => file(name).exists,
  read: (name) => file(name).textSync(),
};

/** `uri`: the file's uri for sharing, or null when it does not exist yet. */
export const logFiles: LogFiles = { fs, uri: (name) => (file(name).exists ? file(name).uri : null) };

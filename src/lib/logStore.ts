import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { addSink, log, type LogEntry } from './log';
import { createFileSink, LOG_NAME, parseLogText, readLogText, type LogFileFs } from './logFile';

// The phone's log files live in documentDirectory/logs/ (phone spec §4.1). src/lib/logStore.web.ts is the
// web build's stand-in: the in-memory ring buffer only.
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

let installed = false;
export function installLogFile(): void {
  if (installed) return;
  installed = true;
  addSink(createFileSink(fs));
}

// Everything the files hold (earlier sessions too), oldest first; the ring buffer if they cannot be read.
export async function readLogEntries(): Promise<LogEntry[]> {
  try {
    return parseLogText(readLogText(fs));
  } catch {
    return log.entries();
  }
}

// Diagnose / Logboek → "Exporteer logboek": the current file through the share sheet. False when there is
// no file yet or the phone cannot share.
export async function exportLog(): Promise<boolean> {
  const f = file(LOG_NAME);
  if (!f.exists || !(await Sharing.isAvailableAsync())) return false;
  await Sharing.shareAsync(f.uri, { mimeType: 'text/plain', dialogTitle: 'kompas.log' });
  return true;
}

import { fileSharer } from '@/platform/registry';
import { logFileUri, logFs as fs } from '@/platform/providers/logFiles';
import { addSink, log, type LogEntry } from './log';
import { createFileSink, LOG_NAME, parseLogText, readLogText } from './logFile';

// The phone's log files live in documentDirectory/logs/ (phone spec §4.1, src/platform/providers/logFiles.ts).
// src/lib/logStore.web.ts is the web build's stand-in: the in-memory ring buffer only.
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
  const uri = logFileUri(LOG_NAME);
  if (!uri || !(await fileSharer().isAvailable())) return false;
  await fileSharer().share(uri, { mime: 'text/plain', title: 'kompas.log' });
  return true;
}
